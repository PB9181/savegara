import { useCallback, useEffect, useState } from "react";
import { api, patch, post, npr } from "../shared/portal-api";
import { NEXUS_PERMISSIONS } from "../shared/nexus-permissions";

function useLoad<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const reload = useCallback(async () => {
    try { setData(await api<T>(path)); setError(""); }
    catch (e: any) { setError(e.message); }
  }, [path]);
  useEffect(() => { reload(); }, [reload]);
  return { data, error, reload };
}


/** Settings sections (Categories, Team & roles) + Money refund queue.
 *  Split so each lives under its own tab — no mixed pages. */
export function Categories() {
  const cats = useLoad<any>("/nexus/categories");
  const [msg, setMsg] = useState("");
  const [form, setForm] = useState({ name: "", icon: "", parentId: "", imageUrl: "", description: "", sortOrder: "99" });
  const act = async (fn: () => Promise<any>, done: string) => {
    try { await fn(); setMsg(done); cats.reload(); }
    catch (e: any) { setMsg(e.message); }
  };
  const list: any[] = cats.data?.categories ?? [];
  return <>
    {msg && <p className="pt-ok" role="status">{msg}</p>}
    <section className="pt-card"><h2>Categories</h2>
      <p className="pt-muted">Add, edit, deactivate or delete categories and subcategories.
        Deals can belong to several categories; a parent shows its children's deals too.
        {cats.data && !cats.data.canManage ? " Your role can view but not manage categories." : ""}</p>
      {cats.error && <p className="pt-error">{cats.error}</p>}
      {list.map((c) => (
        <p key={c.id} style={{ marginLeft: c.parentId ? 24 : 0 }}>
          {c.icon ?? "🎟️"} <strong>{c.name}</strong> <span className="pt-muted">/{c.slug}
          {c.parentId ? ` · sub of ${list.find((x) => x.id === c.parentId)?.name ?? "?"}` : ""}
          {" "}· {c.dealCount ?? 0} deals · {c.isActive ? "active" : "inactive"}</span>{" "}
          <button className="pt-btn-ghost" onClick={() => {
            const name = window.prompt("Category name", c.name); if (!name) return;
            const icon = window.prompt("Icon (emoji)", c.icon ?? "") ?? c.icon;
            void act(() => patch(`/nexus/categories/${c.id}`, { name, icon }), "Category updated ✓");
          }}>Edit</button>{" "}
          <button className="pt-btn-ghost" onClick={() => void act(
            () => patch(`/nexus/categories/${c.id}`, { isActive: !c.isActive }),
            c.isActive ? "Category deactivated (hidden from customers)" : "Category activated ✓")}>
            {c.isActive ? "Deactivate" : "Activate"}</button>{" "}
          <button className="pt-btn-ghost" onClick={() => {
            if (window.confirm(`Delete ${c.name}? Only possible when unused.`))
              void act(() => api(`/nexus/categories/${c.id}`, { method: "DELETE" }), "Category deleted");
          }}>Delete</button>
        </p>
      ))}
      <div className="pt-form"><h3>Add category / subcategory</h3>
        <div className="pt-row">
          <label>Name<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Dental Implants" /></label>
          <label>Icon<input value={form.icon} onChange={(e) => setForm({ ...form, icon: e.target.value })} placeholder="🦷" /></label>
          <label>Parent (optional)<select value={form.parentId} onChange={(e) => setForm({ ...form, parentId: e.target.value })}>
            <option value="">Top level</option>
            {list.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select></label>
          <label>Sort order<input type="number" value={form.sortOrder} onChange={(e) => setForm({ ...form, sortOrder: e.target.value })} /></label>
        </div>
        <label>Image URL (https, optional)<input value={form.imageUrl} onChange={(e) => setForm({ ...form, imageUrl: e.target.value })} /></label>
        <label>Description<input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
        <button className="pt-btn" onClick={() => void act(async () => {
          await post("/nexus/categories", { name: form.name, icon: form.icon || undefined,
            parentId: form.parentId || undefined, imageUrl: form.imageUrl || undefined,
            description: form.description || undefined, sortOrder: parseInt(form.sortOrder) || 99 });
          setForm({ name: "", icon: "", parentId: "", imageUrl: "", description: "", sortOrder: "99" });
        }, "Category added ✓ It appears for customers immediately")}>Add category</button>
      </div>
    </section>

  </>;
}

/** Customer refunds due — Money tab, next to vendor payouts. */
export function RefundQueue() {
  const refunds = useLoad<any>("/nexus/refunds");
  const [msg, setMsg] = useState("");
  const act = async (fn: () => Promise<any>, done: string) => {
    try { await fn(); setMsg(done); refunds.reload(); }
    catch (e: any) { setMsg(e.message); }
  };
  return <>
    {msg && <p className="pt-ok" role="status">{msg}</p>}
    <section className="pt-card"><h2>Refund queue — customer money back</h2>
      <p className="pt-muted">{refunds.data?.note ?? "Customer cancellations with prepaid money land here."}</p>
      {(refunds.data?.refunds ?? []).length === 0 && <p className="pt-muted">No refunds due 🎉</p>}
      {(refunds.data?.refunds ?? []).map((r: any) => (
        <p key={r.id}><strong>{npr(r.amountPaisa)}</strong>
          {r.kind === "booking_fee" ? " booking fee" : ""}
          {" · "}{r.dealTitle} · {r.customerName} · {r.claimCode}
          {r.receiptNumber ? ` · ${r.receiptNumber}` : ""}
          {r.provider || r.transactionRef ? ` · ${[r.provider, r.transactionRef].filter(Boolean).join(" ")}` : ""}{" "}
          <button className="pt-btn-ghost" onClick={() => {
            const method = window.prompt("Refund method (eSewa/Khalti/bank…)"); if (!method) return;
            const reference = window.prompt("Transaction reference"); if (!reference) return;
            if (!window.confirm("Confirm the refund money has actually been sent? SaveGara records the refund; sending money back is manual until merchant refunds are connected.")) return;
            void act(() => post(`/nexus/refunds/${r.id}/mark-refunded`,
              { method, reference, confirmSent: true }), "Refund marked sent ✓ Customer notified");
          }}>Mark refunded</button></p>
      ))}
    </section>

  </>;
}

/** Nexus admins + built-in/custom roles — Settings.
 * Custom roles are real API permissions, not labels: tick only what the
 * person needs, assign the role, and the server enforces it. */
export function TeamRoles() {
  const users = useLoad<any>("/nexus/users");
  const roles = useLoad<any>("/nexus/roles");
  const [msg, setMsg] = useState("");
  const [member, setMember] = useState({ name: "", email: "", password: "", roleId: "role_support_admin" });
  const [roleForm, setRoleForm] = useState<any>({
    id: "", name: "", description: "", permissions: [] as string[] });
  const act = async (fn: () => Promise<any>, done: string) => {
    try {
      const r = await fn();
      setMsg(r?.message ?? done); users.reload(); roles.reload();
      return r;
    } catch (e: any) { setMsg(e.message); return null; }
  };
  const roleList: any[] = roles.data?.roles ?? [];
  const permissionDefs: any[] = roles.data?.permissions ?? NEXUS_PERMISSIONS;
  const groups = [...new Set(permissionDefs.map((x) => x.group))];
  const togglePermission = (key: string, checked: boolean) =>
    setRoleForm({ ...roleForm, permissions: checked
      ? [...new Set([...roleForm.permissions, key])]
      : roleForm.permissions.filter((x: string) => x !== key) });
  const editRole = (role: any) => setRoleForm({
    id: role.id, name: role.name, description: role.description ?? "",
    permissions: role.permissions ?? [] });
  const clearRole = () => setRoleForm({ id: "", name: "", description: "", permissions: [] });
  const memberRoleValue = (u: any) => u.roleId ?? `role_${u.role}`;
  return <>
    {msg && <p className="pt-ok" role="status">{msg}</p>}
    {(users.error || roles.error) && <p className="pt-error">{users.error || roles.error}</p>}

    <section className="pt-card pt-team">
      <h2>Nexus team</h2>
      <p className="pt-muted">Assign a built-in preset or your own custom role.
        Permissions are enforced by the server, not just hidden on screen.</p>
      <div className="pt-list">
      {(users.data?.users ?? []).map((u: any) => (
        <article className="pt-item pt-team-row" key={u.id}>
          <div><strong>{u.name}</strong><br />
            <span className="pt-muted">{u.email} · {u.status}
              {u.twoFactorEnabled ? " · 2FA on" : " · 2FA off"}
              {u.mustChangePassword ? " · temporary password" : ""}</span></div>
          <label>Role<select value={memberRoleValue(u)} aria-label={`Role for ${u.email}`}
            onChange={(e) => void act(
              () => patch(`/nexus/users/${u.id}`, { roleId: e.target.value }),
              "Role updated ✓")}>
            {roleList.filter((r) => r.isActive || r.id === memberRoleValue(u))
              .map((r) => <option key={r.id} value={r.id}>
                {r.name}{r.isSystem ? "" : " (custom)"}{r.isActive ? "" : " — inactive"}</option>)}
          </select></label>
          <button className="pt-btn-ghost" onClick={() => void act(
            () => patch(`/nexus/users/${u.id}`,
              { status: u.status === "active" ? "disabled" : "active" }),
            "Account updated")}>{u.status === "active" ? "Disable" : "Enable"}</button>
        </article>
      ))}
      </div>
      <details className="pt-collapse">
        <summary><strong>Add Nexus admin</strong></summary>
        <div className="pt-form">
          <div className="pt-filter-grid pt-filter-grid-3">
            <label>Name<input value={member.name}
              onChange={(e) => setMember({ ...member, name: e.target.value })} /></label>
            <label>Email<input type="email" value={member.email}
              onChange={(e) => setMember({ ...member, email: e.target.value })} /></label>
            <label>Role<select value={member.roleId}
              onChange={(e) => setMember({ ...member, roleId: e.target.value })}>
              {roleList.filter((r) => r.isActive).map((r) =>
                <option key={r.id} value={r.id}>{r.name}{r.isSystem ? "" : " (custom)"}</option>)}
            </select></label>
            <label>Temporary password (12+, replaced at first sign-in)
              <input type="password" value={member.password}
                onChange={(e) => setMember({ ...member, password: e.target.value })} /></label>
          </div>
          <button className="pt-btn" onClick={() => void act(async () => {
            const r = await post("/nexus/users", member);
            setMember({ name: "", email: "", password: "", roleId: "role_support_admin" });
            return r;
          }, "Nexus admin created ✓")}>Create admin</button>
        </div>
      </details>
    </section>

    <section className="pt-card pt-roles">
      <h2>Roles &amp; permissions</h2>
      <p className="pt-muted">{roles.data?.note ??
        "Create a role for the exact job — for example “Kathmandu vendor checker” with vendor review + support only."}</p>
      <div className="pt-role-grid">
        {roleList.map((r) => <article className="pt-item" key={r.id}>
          <div className="pt-flex"><strong>{r.name}</strong>
            <span className={`pt-badge ${r.isActive ? "" : "warn"}`}>
              {r.isSystem ? "Built-in" : "Custom"}{r.isActive ? "" : " · inactive"}</span></div>
          <p className="pt-muted">{r.description || "No description."}</p>
          <p className="pt-muted">{r.permissions.length} permissions · {r.memberCount} member(s)</p>
          {!r.isSystem && <div className="pt-row-actions">
            <button className="pt-btn-ghost" onClick={() => editRole(r)}>Edit</button>
            <button className="pt-btn-ghost" onClick={() => void act(
              () => patch(`/nexus/roles/${r.id}`, { isActive: !r.isActive }),
              r.isActive ? "Role deactivated" : "Role activated ✓")}>
              {r.isActive ? "Deactivate" : "Activate"}</button>
            <button className="pt-btn-ghost" disabled={r.memberCount > 0}
              title={r.memberCount ? "Reassign members first" : "Delete role"}
              onClick={() => {
                if (window.confirm(`Delete custom role “${r.name}”?`))
                  void act(() => api(`/nexus/roles/${r.id}`, { method: "DELETE" }),
                    "Role deleted");
              }}>Delete</button>
          </div>}
        </article>)}
      </div>

      <details className="pt-collapse" open={!!roleForm.id}>
        <summary><strong>{roleForm.id ? `Edit custom role — ${roleForm.name}` : "Create custom role"}</strong></summary>
        <div className="pt-form">
          <div className="pt-filter-grid pt-filter-grid-3">
            <label>Role name<input value={roleForm.name} placeholder="Kathmandu vendor checker"
              onChange={(e) => setRoleForm({ ...roleForm, name: e.target.value })} /></label>
            <label>Description<input value={roleForm.description}
              placeholder="What this person is responsible for"
              onChange={(e) => setRoleForm({ ...roleForm, description: e.target.value })} /></label>
          </div>
          <div className="pt-permission-groups">
            {groups.map((group) => <fieldset key={group}>
              <legend>{group}</legend>
              {permissionDefs.filter((x) => x.group === group).map((perm) =>
                <label className="pt-check" key={perm.key}>
                  <input type="checkbox"
                    checked={roleForm.permissions.includes(perm.key)}
                    onChange={(e) => togglePermission(perm.key, e.target.checked)} />
                  {perm.label}
                </label>)}
            </fieldset>)}
          </div>
          <div className="pt-row-actions">
            <button className="pt-btn"
              disabled={roleForm.name.trim().length < 2 || !roleForm.permissions.length}
              onClick={() => void act(async () => {
                const payload = { name: roleForm.name, description: roleForm.description,
                  permissions: roleForm.permissions };
                const r = roleForm.id
                  ? await patch(`/nexus/roles/${roleForm.id}`, payload)
                  : await post("/nexus/roles", payload);
                clearRole(); return r;
              }, roleForm.id ? "Role updated ✓" : "Custom role created ✓")}>
              {roleForm.id ? "Save role" : "Create custom role"}</button>
            {roleForm.id && <button className="pt-btn-ghost" onClick={clearRole}>Cancel edit</button>}
            <span className="pt-muted">{roleForm.permissions.length} permission(s) ticked</span>
          </div>
        </div>
      </details>
    </section>
  </>;
}
