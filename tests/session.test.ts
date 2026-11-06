import {test} from 'node:test';
import assert from 'node:assert/strict';
import {MeetingSession, AuthorizationError} from '@jetbridge/sdk-core';
test('session exposes immutable connection and typed closure state from one core call', async()=>{
 const call:any={state:'idle',async connect(){this.state='connected';this.onStateChange(this.state)},async join(){this.state='joined';this.onStateChange(this.state)},async leave(){this.state='closed';this.onStateChange(this.state)}};
 const session=new MeetingSession(call);const before=session.getSnapshot();let changes=0;const stop=session.subscribe(()=>changes++);
 await session.join('ws://fake',{token:'grant',project:'p',room:'r'});
 assert.equal(session.getSnapshot().state,'joined');assert.equal(before.state,'idle');
 call.onError(new AuthorizationError('removed','Removed'));
 assert.equal(session.getSnapshot().error?.code,'removed');assert.ok(changes>0);stop();await session.leave();
});
