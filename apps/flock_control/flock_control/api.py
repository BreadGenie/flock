"""Private protocol-1 WSGI surface. No Frappe desk or generic document API exposed."""
import hmac
import json
import os
from time import perf_counter
from pathlib import Path
import frappe
from flock_control.authority import grants, enforcement, sessions
from flock_control.processing import recording, runs, transcription
from flock_control.authority.operations import ControlError, digest

def application(environ, start_response):
    started = perf_counter()
    lock_ms = 0.0
    status = '200 OK'
    try:
        path=environ.get('PATH_INFO','')
        processing_action = path.removeprefix('/internal/v1/processing-') if path.startswith('/internal/v1/processing-') else None
        capture_action = path.removeprefix('/internal/v1/transcription-') if path.startswith('/internal/v1/transcription-') else None
        recording_action = path.removeprefix('/internal/v1/recording-') if path.startswith('/internal/v1/recording-') else None
        source_id = None
        if capture_action and capture_action.startswith('source/'):
            capture_action, source_id = capture_action.split('/', 1)
        authenticated_worker = (processing_action in runs.WORKER_ACTIONS or capture_action in transcription.WORKER_ACTIONS
                                or recording_action in recording.WORKER_ACTIONS)
        operator=None
        if path=='/operator/v1/usage-quarantine':
            from flock_control.metering.quarantine import authenticate
            operator=authenticate(environ.get('HTTP_AUTHORIZATION',''))
        elif not authenticated_worker:
            fleet = Path(os.environ['FLOCK_DATA_DIR'], 'fleet-secret').read_text().strip()
            if not hmac.compare_digest(environ.get('HTTP_AUTHORIZATION', ''), 'Bearer '+fleet):
                raise ControlError('invalid_fleet_credentials')
        protocol = environ.get('HTTP_X_FLOCK_PROTOCOL')
        # Processing workers run apart from control, and those deployed before the
        # Flock rename still send the old header. Everything else uses the new one.
        if protocol is None and authenticated_worker:
            protocol = environ.get('HTTP_X_JETBRIDGE_PROTOCOL')
        if protocol != '1':
            raise ControlError('unsupported_protocol')
        if environ.get('REQUEST_METHOD') != 'POST':
            raise ControlError('invalid_request')
        length = int(environ.get('CONTENT_LENGTH') or 0)
        maximum = 16384
        if path in ('/internal/v1/usage-checkpoints', '/internal/v1/usage-retirement'):
            maximum = 131072
        if capture_action == 'checkpoint':
            maximum = 65536
        if capture_action == 'append':
            maximum = 1_450_000
        if not 0 <= length <= maximum:
            raise ControlError('invalid_request')
        b = json.loads(environ['wsgi.input'].read(length) or '{}')
        if authenticated_worker:
            runs.authenticate_worker(environ.get('HTTP_AUTHORIZATION', ''),b)
        frappe.init(site='control.localhost', sites_path=os.getcwd())
        frappe.local.project_lock_ms = 0.0
        frappe.local.room_lock_ms = 0.0
        frappe.connect()
        frappe.db.sql("SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED")
        # Cold framework initialization can read metadata before request dispatch.
        # Discard that pre-request transaction and BEGIN with the session profile;
        # no policy callback or request mutation has run at this point.
        frappe.db.rollback()
        path = environ['PATH_INFO']
        if path == '/operator/v1/usage-quarantine':
            from flock_control.metering.quarantine import quarantine
            result=quarantine(b,operator)
        elif recording_action in recording.APPLICATION_ACTIONS:
            result = recording.application(recording_action, grants.backend(b.get('backend_authorization')), b['request'])
        elif recording_action is not None:
            result = recording.dispatch(recording_action, b)
        elif capture_action in ('artifact', 'ack'):
            result = transcription.application(capture_action, grants.backend(b.get('backend_authorization')), b['request'])
        elif capture_action is not None:
            result = transcription.dispatch(capture_action, {**b, 'source': source_id} if source_id else b)
        elif processing_action is not None:
            result = runs.dispatch(processing_action, b)
        elif path == '/internal/v1/issue-grant':
            result = grants.issue(grants.backend(b.get('backend_authorization')), b['request'])
        elif path.removeprefix('/internal/v1/') in ('ensure-session','get-session','end-session'):
            method = path.removeprefix('/internal/v1/').split('-')[0]
            result = getattr(sessions, method)(grants.backend(b.get('backend_authorization')), b['request'])
        elif path.removeprefix('/internal/v1/') in ('lobby-enter','lobby-snapshot','lobby-decide','lobby-role','lobby-leave','lobby-moderate'):
            from flock_control.authority import lobby
            method = {'lobby-enter':'enter','lobby-snapshot':'snapshot','lobby-decide':'decide','lobby-role':'set_role','lobby-leave':'leave','lobby-moderate':'moderate'}[path.removeprefix('/internal/v1/')]
            result = getattr(lobby, method)(b)
        elif path in ('/internal/v1/room-policy','/internal/v1/room-manage'):
            from flock_control.authority import lobby
            result = getattr(lobby, 'manage' if path.endswith('manage') else 'policy')(grants.backend(b.get('backend_authorization')), b['request'])
        elif path.removeprefix('/internal/v1/') in ('webhook-configure','ensure-room','webhook-claim','webhook-ack'):
            from flock_control.authority import webhooks
            method=path.removeprefix('/internal/v1/')
            if method in ('webhook-claim','webhook-ack'):
                result=getattr(webhooks, method.split('-')[1])(b)
            else:
                project=grants.backend(b.get('backend_authorization'))
                result=getattr(webhooks, 'configure' if method=='webhook-configure' else 'ensure_room')(project,b['request'])
        elif path == '/internal/v1/inspect-grant':
            result = sessions.inspect_grant(b)
        elif path == '/internal/v1/consume-grant':
            result = grants.consume(b)
        elif path == '/internal/v1/release-connection':
            result = grants.release(b)
        elif path == '/internal/v1/admit':
            result = grants.admit(b)
        elif path == '/internal/v1/moderate':
            result = enforcement.moderate(grants.backend(b.get('backend_authorization')), b['request'])
        elif path.removeprefix('/internal/v1/') in ('lease','activate','pending','receipt','reconcile','retire'):
            result = getattr(enforcement,path.removeprefix('/internal/v1/'))(b)
        elif path.removeprefix('/internal/v1/') in ('usage-checkpoint','usage-checkpoints','usage-revision','usage-seal','usage-evidence','usage-retirement'):
            from flock_control.metering.ledger import dispatch
            result = dispatch(path.removeprefix('/internal/v1/'), b)
        elif path == '/internal/v1/room':
            project = grants.backend(b.get('backend_authorization'))
            if project != b.get('project'):
                raise ControlError('scope_mismatch')
            row = frappe.db.get_value('Room', digest([project,b.get('room')]), ['project','room_id'], as_dict=True)
            if not row:
                raise ControlError('not_found')
            result = dict(project=project, id=row.room_id)
        elif path == '/internal/v1/operation':
            project = grants.backend(b.get('backend_authorization'))
            row = frappe.db.get_value('Operation', digest([project, b.get('operation_id')]), ['status', 'result'], as_dict=True)
            if not row:
                raise ControlError('not_found')
            enforcement.observe_closure(project, b.get('operation_id'))
            result = dict(status=row.status, result=json.loads(row.result), enforcement=frappe.db.get_value('Outbox', digest([project,b.get('operation_id')]), ['delivered_at','enforcement_receipt','assignment_receipts'], as_dict=True))
            if result['enforcement'] and result['enforcement'].delivered_at:
                result['enforcement'].delivered_at = result['enforcement'].delivered_at.isoformat() + 'Z'
        elif path == '/internal/v1/health':
            frappe.db.sql('select 1')
            result = dict(status='ok',protocol=1,execution_protocols=[1,2],execution_cohorts=True)
        else:
            raise ControlError('not_found')
        frappe.db.commit()
    except ControlError as e:
        if getattr(frappe.local, 'db', None):
            frappe.db.rollback()
        status = '404 Not Found' if e.code == 'not_found' else '403 Forbidden'
        result = dict(code=e.code, message=str(e))
    except Exception as error:
        if getattr(frappe.local, 'db', None):
            frappe.db.rollback()
        import traceback
        if capture_action is None and recording_action is None:
            traceback.print_exc()
        elif recording_action is not None or capture_action in ('start', 'touch', 'stop'):
            # Processing requests can contain media and credentials. Log exception
            # locations without the request, exception text, or local variables.
            frame = traceback.extract_tb(error.__traceback__)[-1]
            print(f'Processing error {type(error).__name__} in {Path(frame.filename).name}:{frame.lineno}', flush=True)
        status, result = '500 Internal Server Error', dict(code='control_unavailable')
    finally:
        lock_ms = getattr(frappe.local, 'project_lock_ms', 0.0)
        room_ms = getattr(frappe.local, 'room_lock_ms', 0.0)
        frappe.destroy()
    start_response(status, [('Content-Type','application/json'), ('Server-Timing', f'control;dur={(perf_counter()-started)*1000:.3f}, project_lock;dur={lock_ms:.3f}, room_lock;dur={room_ms:.3f}')])
    return [json.dumps(result).encode()]
