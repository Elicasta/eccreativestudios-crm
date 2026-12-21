"use client";
import { useRouter } from "next/navigation";
import { workspaceHref } from "@/lib/workspaces";
export default function WorkspacePicker({ memberships, selected, path = "/", allowAll = true }) {
  const router = useRouter();
  return <label className="block min-w-0 text-[10px] uppercase tracking-widest text-neutral-500">
    Workspace
    <select aria-label="Business workspace" value={selected} onChange={e => router.push(workspaceHref(path,e.target.value))} className="mt-1 block max-w-full w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm font-semibold normal-case tracking-normal text-neutral-900">
      {memberships.map(m => <option key={m.organization_id} value={m.organization_id}>{m.organizations.name}</option>)}
      {allowAll && memberships.length > 1 && memberships.every(m => m.role === "owner") && <option value="all">All Businesses</option>}
    </select>
  </label>;
}
