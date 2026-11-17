"""Private protocol-1 WSGI surface. No Frappe desk or generic document API exposed."""
import hmac
import json
import os
from time import perf_counter
from pathlib import Path
import frappe
from jetbridge_control.authority import grants, enforcement, sessions
from jetbridge_control.processing import runs
from jetbridge_control.authority.operations import ControlError, digest

def application(environ, start_response):
    started = perf_counter()
    lock_ms = 0.0
    status = '200 OK'
    try:
        path=environ.get('PATH_INFO','')
        processing_action = path.removeprefix('/internal/v1/processing-') if path.startswith('/internal/v1/processing-') else None
        operator=None
        if path=='/operator/v1/usage-quarantine':
            from jetbridge_control.metering.quarantine import authenticate
            operator=authenticate(environ.get('HTTP_AUTHORIZATION',''))
        elif processing_action not in runs.WORKER_ACTIONS:
            fleet = Path(os.environ['JETBRIDGE_DATA_DIR'], 'fleet-secret').read_text().strip()
            if not hmac.compare_digest(environ.get('HTTP_AUTHORIZATION', ''), 'Bearer '+fleet):
                raise ControlError('invalid_fleet_credentials')
        if environ.get('HTTP_X_JETBRIDGE_PROTOCOL') != '1':
            raise ControlError('unsupported_protocol')
        if environ.get('REQUEST_METHOD') != 'POST':
            raise ControlError('invalid_request')
        length = int(environ.get('CONTENT_LENGTH') or 0)
        if length > (131072 if path in ('/internal/v1/usage-checkpoints','/internal/v1/usage-retirement') else 16384):
            raise ControlError('invalid_request')
        b = json.loads(environ['wsgi.input'].read(length) or '{}')
        if processing_action in runs.WORKER_ACTIONS:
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
            from jetbridge_control.metering.quarantine import quarantine
            result=quarantine(b,operator)
        elif processing_action is not None:
            result = runs.dispatch(processing_action, b)
        elif path == '/internal/v1/issue-grant':
            result = grants.issue(grants.backend(b.get('backend_authorization')), b['request'])
        elif path.removeprefix('/internal/v1/') in ('ensure-session','get-session','end-session'):
            method = path.removeprefix('/internal/v1/').split('-')[0]
            result = getattr(sessions, method)(grants.backend(b.get('backend_authorization')), b['request'])
        elif path.removeprefix('/internal/v1/') in ('lobby-enter','lobby-snapshot','lobby-decide','lobby-role','lobby-leave','lobby-moderate'):
            from jetbridge_control.authority import lobby
            method = {'lobby-enter':'enter','lobby-snapshot':'snapshot','lobby-decide':'decide','lobby-role':'set_role','lobby-leave':'leave','lobby-moderate':'moderate'}[path.removeprefix('/internal/v1/')]
            result = getattr(lobby, method)(b)
        elif path in ('/internal/v1/room-policy','/internal/v1/room-manage'):
            from jetbridge_control.authority import lobby
            result = getattr(lobby, 'manage' if path.endswith('manage') else 'policy')(grants.backend(b.get('backend_authorization')), b['request'])
        elif path.removeprefix('/internal/v1/') in ('webhook-configure','ensure-room','webhook-claim','webhook-ack'):
            from jetbridge_control.authority import webhooks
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
            from jetbridge_control.metering.ledger import dispatch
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
    except Exception:
        if getattr(frappe.local, 'db', None):
            frappe.db.rollback()
        import traceback
        traceback.print_exc()
        status, result = '500 Internal Server Error', dict(code='control_unavailable')
    finally:
        lock_ms = getattr(frappe.local, 'project_lock_ms', 0.0)
        room_ms = getattr(frappe.local, 'room_lock_ms', 0.0)
        frappe.destroy()
    start_response(status, [('Content-Type','application/json'), ('Server-Timing', f'control;dur={(perf_counter()-started)*1000:.3f}, project_lock;dur={lock_ms:.3f}, room_lock;dur={room_ms:.3f}')])
    return [json.dumps(result).encode()]
