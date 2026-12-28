import { useCallback, useEffect, useState } from "react";
import { api, patch, post, npr } from "../shared/portal-api";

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

const ROLES = ["nexus_super_admin", "platform_admin", "vendor_manager", "finance_admin", "support_admin"];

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
        <p key={r.id}><strong>{npr(r.amountPaisa)}</strong> · {r.dealTitle} · {r.customerName} · {r.claimCode}{" "}
          <button className="pt-btn-ghost" onClick={() => {
            const method = window.prompt("Refund method (eSewa/Khalti/bank…)"); if (!method) return;
            const reference = window.prompt("Transaction reference"); if (!reference) return;
            if (!window.confirm("Confirm the refund money has actually been sent?")) return;
            void act(() => post(`/nexus/refunds/${r.id}/mark-refunded`,
              { method, reference, confirmSent: true }), "Refund marked sent ✓ Customer notified");
          }}>Mark refunded</button></p>
      ))}
    </section>

  </>;
}

/** Nexus admins + roles — Settings. Password resets: Settings → My account. */
export function TeamRoles() {
  const users = useLoad<any>("/nexus/users");
  const [msg, setMsg] = useState("");
  const [member, setMember] = useState({ name: "", email: "", password: "", role: "support_admin" });
  const act = async (fn: () => Promise<any>, done: string) => {
    try { await fn(); setMsg(done); users.reload(); }
    catch (e: any) { setMsg(e.message); }
  };
  return <>
    {msg && <p className="pt-ok" role="status">{msg}</p>}
    <section className="pt-card"><h2>Nexus team &amp; roles</h2>
      <p className="pt-muted">Super Admin creates admins. Finance marks refunds/payouts,
        Vendor Manager manages categories/vendors, Support handles tickets.</p>
      {(users.data?.users ?? []).map((u: any) => (
        <p key={u.id}><strong>{u.name}</strong> · {u.email} · {u.role} · {u.status}{" "}
          <select value={u.role} aria-label={`Role for ${u.email}`}
            onChange={(e) => void act(() => patch(`/nexus/users/${u.id}`, { role: e.target.value }), "Role updated ✓")}>
            {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>{" "}
          <button className="pt-btn-ghost" onClick={() => void act(
            () => patch(`/nexus/users/${u.id}`, { status: u.status === "active" ? "disabled" : "active" }),
            "Account updated")}>{u.status === "active" ? "Disable" : "Enable"}</button>
        </p>
      ))}
      <div className="pt-form"><h3>Add Nexus admin</h3>
        <div className="pt-row">
          <label>Name<input value={member.name} onChange={(e) => setMember({ ...member, name: e.target.value })} /></label>
          <label>Email<input type="email" value={member.email} onChange={(e) => setMember({ ...member, email: e.target.value })} /></label>
          <label>Temporary password (12+, they must replace it at first sign-in)<input type="password" value={member.password}
            onChange={(e) => setMember({ ...member, password: e.target.value })} /></label>
          <label>Role<select value={member.role} onChange={(e) => setMember({ ...member, role: e.target.value })}>
            {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
          </select></label>
        </div>
        <button className="pt-btn" onClick={() => void act(async () => {
          await post("/nexus/users", member);
          setMember({ name: "", email: "", password: "", role: "support_admin" });
        }, "Nexus admin created ✓ Temporary password only: first sign-in forces their own password, then they turn on 2FA in My account")}>Create admin</button>
      </div>
    </section>
  </>;
}
