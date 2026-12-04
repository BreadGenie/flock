"""Explicit opt-in only: credentials and existing service enrollment supplied by operator.
No Team, credential, subscription, invoice or payment creation.
"""
import os
import pytest
from flock_control.metering.central import Central

@pytest.mark.skipif(os.environ.get('FLOCK_CENTRAL_LIVE')!='1',reason='live Central not authorized by default')
def test_existing_central_subscription_report():
    required=['FLOCK_CENTRAL_URL','FLOCK_CENTRAL_TOKEN','FLOCK_CENTRAL_SERVICE','FLOCK_CENTRAL_PERIOD','FLOCK_CENTRAL_QUANTITY','FLOCK_CENTRAL_SEQUENCE']
    assert all(os.environ.get(k) for k in required),'env-supplied credentials and explicit payload required'
    c=Central.http(os.environ[required[0]],os.environ[required[1]])
    result=c.report(dict(service=os.environ[required[2]],quantity=os.environ[required[4]],cluster=os.environ.get('FLOCK_CENTRAL_CLUSTER'),sequence=int(os.environ[required[5]]),period=os.environ[required[3]]))
    assert result['state']=='recorded'
