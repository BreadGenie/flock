"""Opt-in local wire test: existing auth matrix plus native REST expiry clamp."""
import runpy
import time
import hmac
import hashlib
import base64
import struct
p=runpy.run_path('scripts/probe-turn.py')
attr,session=p['attr'],p['session']
for protocol in ['udp','tcp','tls']:
    s,request=session(protocol)
    try:
        _,challenge=request(3,[attr(25,b'\x11\0\0\0')])
        expiry=int(time.time())+3
        username=f'{expiry}:alpha:expiry-probe'.encode()
        password=base64.b64encode(hmac.new(p['secret'],username,hashlib.sha1).digest())
        realm,nonce=challenge[20],challenge[21]
        key=hashlib.md5(username+b':'+realm+b':'+password).digest()
        auth=[attr(6,username),attr(20,realm),attr(21,nonce)]
        t,a=request(3,[attr(25,b'\x11\0\0\0')]+auth,key)
        assert t==0x103,(protocol,t,p['code'](a))
        lifetime=struct.unpack('!I',a[13])[0]
        assert 0 < lifetime <= 3,(protocol,lifetime)
        time.sleep(max(0,expiry-time.time()+0.2))
        try:
            t,a=request(4,[attr(13,struct.pack('!I',300))]+auth,key)
            assert t!=0x104 or struct.unpack('!I',a[13])[0]==0,(protocol,t,a)
        except (TimeoutError,RuntimeError,ConnectionError): pass # allocation socket already closed
        print(protocol,'REST authority clamp <=3s; expired refresh cannot extend')
    finally:s.close()
