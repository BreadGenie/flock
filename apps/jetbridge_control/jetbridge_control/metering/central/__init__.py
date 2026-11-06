"""Central's existing service-only contract. No realtime readiness route exists.
Transport injection keeps enrollment and publication explicit; never enabled by gateway.
"""
import json
from decimal import Decimal
from urllib.request import Request, urlopen

PREFIX='/api/method/central.billing.api.billing_api.'

class Central:
    def __init__(self, request, token):
        self.request=request
        self.headers={'X-Pilot-Token':token,'Content-Type':'application/json'}

    @classmethod
    def http(cls,url,token):
        def request(method,path,headers,body):
            data=json.dumps(body).encode() if method=='POST' else None
            if method=='GET' and body:
                from urllib.parse import urlencode
                path+='?'+urlencode(body)
            with urlopen(Request(url.rstrip('/')+path,data=data,headers=headers,method=method),timeout=5) as response:
                return json.load(response)['message']
        return cls(request,token)

    def enroll(self,plan,cluster):
        return self.request('POST',PREFIX+'subscribe_service',self.headers,dict(plan=plan,cluster=cluster))

    def report(self,payload):
        if set(payload)!={'service','quantity','cluster','sequence','period'}: raise ValueError('Central report contract')
        if Decimal(str(payload['quantity']))<0: raise ValueError('negative usage')
        try:
            result=self.request('POST',PREFIX+'report_usage',self.headers,payload)
            return dict(state='recorded' if result.get('recorded') else 'unrecorded',receipt=result)
        except Exception:
            # Includes timeout after server commit. Retry EXACT payload, never create
            # a replacement incremental sequence until this outcome is reconciled.
            return dict(state='unknown')

    def payment(self,reference):
        try:
            result=self.request('GET',PREFIX+'get_checkout_status',self.headers,dict(reference=reference))
            status=str(result.get('status','')).lower()
            return dict(state={'paid':'succeeded','failed':'failed','pending':'pending'}.get(status,'unknown'),receipt=result)
        except Exception:
            return dict(state='unknown')

    def readiness(self,seal):
        return dict(state='unsupported',invoice_ready=False)


class FakeCentral:
    """Executable current contract, no Team/VM creation. One service/period fixture.
    Readiness is deliberately absent: real Central cannot consume Jetbridge seals.
    """
    def __init__(self,mode='Authoritative'):
        self.mode=mode; self.enrolled=False; self.quantity=Decimal(0); self.sequence=-1
        self.lose_response=False; self.unavailable=False; self.payment_status='pending'; self.calls=[]
        self.rollups={}

    def request(self,method,path,headers,body):
        self.calls.append((method,path,dict(body)))
        if headers.get('X-Pilot-Token')!='test-pilot': raise PermissionError('pilot credential')
        if self.unavailable: raise TimeoutError('Central unavailable')
        name=path.removeprefix(PREFIX)
        if name=='subscribe_service':
            self.enrolled=True
            return dict(subject='service-only-subject',plan=body['plan'],cluster=body['cluster'])
        if name=='report_usage':
            if not self.enrolled: raise ValueError('Team is not subscribed')
            key=(body['service'],body['cluster'],body['period'])
            quantity,sequence=self.rollups.get(key,(Decimal(0),-1))
            q=Decimal(str(body['quantity'])); seq=int(body['sequence'])
            if q<0: raise ValueError('negative usage')
            if self.mode=='Incremental':
                if seq>sequence: quantity+=q;sequence=seq
            else:
                if q<quantity: raise ValueError('Usage total can only increase')
                quantity=q
            self.rollups[key]=(quantity,sequence);self.quantity=quantity;self.sequence=sequence
            if self.lose_response:
                self.lose_response=False
                raise TimeoutError('committed, response lost')
            return dict(recorded=True,service_subject='service-only-subject')
        if name=='get_checkout_status': return dict(status=self.payment_status)
        raise NotImplementedError(name)
