"""Immutable per-session endpoint closure. Caller holds the Room lock.

A fresh endpoint may be authorized after removal; a closed endpoint never reopens.
"""
import frappe
from .operations import digest, insert, ControlError

def identity(project, session, subject, endpoint):
    return digest([project, session, subject, endpoint])

def require_open(project, session, subject, endpoint):
    if frappe.db.exists('Endpoint Closure', identity(project, session, subject, endpoint)):
        raise ControlError('endpoint_closed')

def close(project, session, subject, endpoint):
    key = identity(project, session, subject, endpoint)
    if not frappe.db.exists('Endpoint Closure', key):
        insert('Endpoint Closure', key, project=project, session=session, subject=subject, endpoint=endpoint)
