import React from "react";
import { C } from "../lib/brand";
import { DEMO_WORKSPACES } from "../lib/demo-workspaces";

export function BusinessSelect({ workspace = "eccs", onWorkspace }) {
  return (
    <label className="flex items-center gap-2 text-[10px] uppercase tracking-[0.18em] text-[#bda796]">
      Business
      <select
        aria-label="Business workspace"
        value={workspace}
        onChange={(event) => onWorkspace?.(event.target.value)}
        className="rounded-full bg-white px-3 py-1.5 text-xs font-medium normal-case tracking-normal"
        style={{ color: C.ink }}
      >
        {DEMO_WORKSPACES.map((item) => (
          <option key={item.id} value={item.id}>
            {item.name}
          </option>
        ))}
        <option value="all">All Businesses</option>
      </select>
    </label>
  );
}

export default function TopSwitcher({
  brand = "EC Creative Studios",
  workspace = "eccs",
  onWorkspace,
  app,
  setApp,
  stageLabel,
  onManualOverride,
  showModes = true,
  showDocumentPreview = false,
}) {
  return (
    <div
      className="ecc-top-switcher sticky top-0 z-40 flex flex-wrap items-center justify-between gap-2 px-4 sm:px-6 py-2.5"
      style={{ background: C.charcoal }}
    >
      <div className="flex items-center gap-3 min-w-0">
        <span className="ecc-display text-white text-base sm:text-lg whitespace-nowrap">
          {brand}
        </span>
        <span
          className="hidden lg:inline text-xs ecc-body"
          style={{ color: C.taupe }}
        >
          Demo · saved on this device · {stageLabel}
        </span>
      </div>
      <BusinessSelect workspace={workspace} onWorkspace={onWorkspace} />
      {showDocumentPreview && workspace !== "all" && app === "admin" && <a href={'/demo/client-documents?workspace='+workspace} className="text-xs px-3 py-1.5 rounded-full bg-white font-medium" style={{color:C.ink}}>Quote & invoice workflow</a>}
      {showModes ? (
      <div
        className="flex items-center gap-1 rounded-full p-0.5"
        style={{ background: "rgba(255,255,255,0.1)" }}
      >
        {["admin", "client"].map((a) => (
          <button
            key={a}
            onClick={() => setApp(a)}
            className="text-xs px-3 py-1.5 rounded-full font-medium transition"
            style={{
              background: app === a ? C.forest : "transparent",
              color: app === a ? "#fff" : C.taupe,
            }}
          >
            {a === "admin" ? "Admin / CRM" : "Client Portal"}
          </button>
        ))}
        {onManualOverride && (
          <button
            onClick={onManualOverride}
            className="text-xs px-3 py-1.5 rounded-full font-medium transition"
            style={{ background: C.cream, color: C.ink }}
            title="Manual Override"
          >
            Manual
          </button>
        )}
      </div>
      ) : null}
    </div>
  );
}
