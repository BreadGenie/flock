"""Explicit opt-in only: credentials and existing service enrollment supplied by operator.
No Team, credential, subscription, invoice or payment creation.
"""
import os
import pytest
from jetbridge_control.metering.central import Central

@pytest.mark.skipif(os.environ.get('JETBRIDGE_CENTRAL_LIVE')!='1',reason='live Central not authorized by default')
def test_existing_central_subscription_report():
    required=['JETBRIDGE_CENTRAL_URL','JETBRIDGE_CENTRAL_TOKEN','JETBRIDGE_CENTRAL_SERVICE','JETBRIDGE_CENTRAL_PERIOD','JETBRIDGE_CENTRAL_QUANTITY','JETBRIDGE_CENTRAL_SEQUENCE']
    assert all(os.environ.get(k) for k in required),'env-supplied credentials and explicit payload required'
    c=Central.http(os.environ[required[0]],os.environ[required[1]])
    result=c.report(dict(service=os.environ[required[2]],quantity=os.environ[required[4]],cluster=os.environ.get('JETBRIDGE_CENTRAL_CLUSTER'),sequence=int(os.environ[required[5]]),period=os.environ[required[3]]))
    assert result['state']=='recorded'
