"""Loopback product login and project grants for the integration pilot."""

from dataclasses import dataclass
from hashlib import scrypt
from hmac import compare_digest
from http.cookies import CookieError, SimpleCookie
import json
from secrets import token_urlsafe
import sqlite3
from threading import Lock
from time import monotonic

COOKIE = "aihuoke_session"
SESSION_SECONDS = 8 * 3600
ROLES = ("manager", "staff", "qa")


@dataclass(frozen=True)
class Principal:
    username: str
    display: str
    tenant: str
    role: str
    employee: int
    projects: frozenset


def password_digest(password, salt):
    return scrypt(password.encode(), salt=salt, n=32768, r=8, p=1, maxmem=64 * 1024 * 1024, dklen=32)


class ProductAuth:
    def __init__(self, config, store):
        data = json.loads(config.read_text(encoding="utf-8"))
        self.tenants = data["tenants"]
        self.accounts = {}
        owned = set()
        employees = {}
        for tenant in self.tenants.values():
            projects = set(tenant["projects"])
            if owned & projects or not all(type(item) is int and item > 0 for item in projects):
                raise ValueError("Each configured project must belong to exactly one tenant")
            if tenant.get("meeting_project") is not None and tenant["meeting_project"] not in projects:
                raise ValueError("Meeting project must belong to its tenant")
            owned |= projects
        for username, account in data["users"].items():
            tenant = account["tenant"]
            projects = frozenset(account["projects"])
            employee = account["employee"]
            if (not projects <= set(self.tenants[tenant]["projects"]) or account["role"] not in ROLES
                    or type(employee) is not int or employee <= 0
                    or employees.setdefault(employee, tenant) != tenant):
                raise ValueError("Invalid project grant or cross-tenant employee mapping")
            principal = Principal(username, account["display"], tenant, account["role"], employee, projects)
            salt, digest = (bytes.fromhex(part) for part in account["password_hash"].split(":"))
            if len(salt) < 16 or len(digest) != 32:
                raise ValueError("Invalid password hash")
            self.accounts[username] = (principal, salt, digest)
        if not self.accounts:
            raise ValueError("At least one product account is required")
        self.store = store
        self.sessions = {}
        self.lock = Lock()
        with sqlite3.connect(self.store) as db:
            db.execute("""CREATE TABLE IF NOT EXISTS project_grant (
                project INTEGER PRIMARY KEY, tenant TEXT NOT NULL, employees TEXT NOT NULL
            )""")

    def login(self, username, password):
        if not isinstance(username, str) or not isinstance(password, str) or len(password) > 512:
            return None
        known = self.accounts.get(username)
        principal, salt, digest = known if known else (None, bytes(16), bytes(32))
        if not compare_digest(password_digest(password, salt), digest) or principal is None:
            return None
        token = token_urlsafe(32)
        now = monotonic()
        with self.lock:
            self.sessions = {key: value for key, value in self.sessions.items() if value[1] > now}
            self.sessions[token] = (principal, now + SESSION_SECONDS)
        return token

    def token(self, header):
        try:
            item = SimpleCookie(header).get(COOKIE)
            return item.value if item else None
        except CookieError:
            return None

    def principal(self, header):
        token = self.token(header)
        with self.lock:
            session = self.sessions.get(token)
            return session[0] if session and session[1] > monotonic() else None

    def logout(self, header):
        with self.lock:
            self.sessions.pop(self.token(header), None)

    def projects(self, principal):
        with sqlite3.connect(self.store) as db:
            rows = db.execute("SELECT project, employees FROM project_grant WHERE tenant=?", (principal.tenant,))
            return principal.projects | {project for project, employees in rows if principal.employee in json.loads(employees)}

    def team(self, principal):
        return {record.employee for record, _, _ in self.accounts.values() if record.tenant == principal.tenant}

    def workflow_actors(self, principal):
        roles = {role: {record.employee for record, _, _ in self.accounts.values()
                        if record.tenant == principal.tenant and record.role == role} for role in ROLES}
        if any(len(values) != 1 for values in roles.values()):
            raise ValueError("The pilot needs one manager, staff member and tester in each tenant")
        return {role: next(iter(values)) for role, values in roles.items()}

    def grant(self, principal, project):
        configured = {item for tenant in self.tenants.values() for item in tenant["projects"]}
        if project in configured:
            raise ValueError("Cannot overwrite a configured project grant")
        employees = sorted(self.workflow_actors(principal).values())
        with sqlite3.connect(self.store) as db:
            db.execute("INSERT INTO project_grant VALUES(?,?,?) ON CONFLICT(project) DO NOTHING",
                       (project, principal.tenant, json.dumps(employees)))
            row = db.execute("SELECT tenant FROM project_grant WHERE project=?", (project,)).fetchone()
            if row != (principal.tenant,):
                raise ValueError("Project grant already belongs to a different tenant")
