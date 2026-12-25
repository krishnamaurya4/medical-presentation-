import { getCtx } from "@/lib/org";
import { SettingsTabs } from "./SettingsTabs";

/** One Integrations section: libraries and connectors, AI models, key and credits, and Claude access. */
export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const c = await getCtx();
  return (
    <>
      <div className="head" style={{ marginBottom: 12 }}><div><a href="/home" className="back">← Home</a><h2>Integrations</h2>
        <span className="note">Everything LuminaMed connects to, in one place: research libraries, your AI key and models, and Claude.</span></div></div>
      <SettingsTabs admin={c.can("integ")} />
      {children}
    </>
  );
}
