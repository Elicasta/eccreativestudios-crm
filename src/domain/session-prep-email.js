export function unlockEmailContent({ firstName, portalUrl, organizationName }) {
  const subject = "Let's plan your session";
  const text = `Hi ${firstName || "there"},\n\nYour session prep is open. Share inspiration, chat with EC Concierge, and we will curate a photoshoot brief for you.\n\n${portalUrl}\n\n${organizationName}`;
  const html = `<div style="background:#F5F0E7;padding:32px 16px;font-family:Georgia,serif;color:#213029">
    <div style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #DED5C8;border-radius:24px;padding:36px 28px">
      <p style="letter-spacing:.22em;text-transform:uppercase;font-size:11px;color:#737A75;margin:0">Emma Cast Creative Studios</p>
      <h1 style="font-weight:500;font-size:32px;margin:16px 0 12px">Let's plan your session</h1>
      <p style="line-height:1.7;margin:0 0 16px">Hi ${firstName || "there"},</p>
      <p style="line-height:1.7;margin:0 0 24px">Your session prep is open. Upload inspiration from your phone, tell us the feeling you want, and chat with EC Concierge. Our team will curate a photoshoot brief before anything is shared back with you.</p>
      <a href="${portalUrl}" style="display:inline-block;background:#213029;color:#fff;text-decoration:none;border-radius:999px;padding:12px 22px;font-family:Arial,sans-serif;font-size:14px">Open session prep</a>
      <p style="margin:28px 0 0;font-style:italic">Emma + Eli</p>
    </div>
  </div>`;
  return { subject, text, html };
}

export function publishEmailContent({ firstName, portalUrl, organizationName }) {
  const subject = "Your photoshoot brief is ready";
  const text = `Hi ${firstName || "there"},\n\nYour photoshoot brief is ready in the client portal:\n${portalUrl}\n\n${organizationName}`;
  const html = `<div style="background:#F5F0E7;padding:32px 16px;font-family:Georgia,serif;color:#213029">
    <div style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #DED5C8;border-radius:24px;padding:36px 28px">
      <p style="letter-spacing:.22em;text-transform:uppercase;font-size:11px;color:#737A75;margin:0">Emma Cast Creative Studios</p>
      <h1 style="font-weight:500;font-size:32px;margin:16px 0 12px">Your brief is ready</h1>
      <p style="line-height:1.7">Hi ${firstName || "there"}, our team finished curating your photoshoot brief. Open it in the portal to review the concept, shot list, mood board, and palette.</p>
      <a href="${portalUrl}" style="display:inline-block;background:#213029;color:#fff;text-decoration:none;border-radius:999px;padding:12px 22px;font-family:Arial,sans-serif;font-size:14px">View your brief</a>
    </div>
  </div>`;
  return { subject, text, html };
}
