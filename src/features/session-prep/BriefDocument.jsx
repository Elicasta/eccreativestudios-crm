"use client";

const C = {
  ink: "#1E2C24",
  cream: "#F4EFE6",
  green: "#24382C",
  muted: "#6F756F",
  line: "#DDD4C7",
};

function SectionLabel({ children }) {
  return (
    <p className="text-[11px] uppercase tracking-[0.28em]" style={{ color: C.muted }}>
      {children}
    </p>
  );
}

export default function BriefDocument({ brief, images = [], printMode = false }) {
  const concept = brief.concept || {};
  const shots = brief.shot_list?.shots || [];
  const mood = brief.mood_board?.images?.length ? brief.mood_board.images : images;
  const palette = brief.color_palette || {};
  const wardrobe = brief.wardrobe || {};
  const thanks = brief.thank_you || {};
  const studio = brief.from_studio?.sessions || [];

  return (
    <article
      className={`brief-document mx-auto max-w-5xl ${printMode ? "print:max-w-none" : ""}`}
      style={{ background: C.cream, color: C.ink }}
    >
      <style>{`
        @media print {
          body { background: white !important; }
          .brief-no-print { display: none !important; }
          .brief-document { box-shadow: none !important; }
        }
        .brief-serif { font-family: "Palatino Linotype", Palatino, "Times New Roman", serif; }
      `}</style>
      <section className="px-6 py-12 sm:px-12 text-center" style={{ background: C.cream }}>
        <p className="brief-serif text-4xl sm:text-5xl italic">Emma Cast</p>
        <p className="mt-2 text-[11px] tracking-[0.34em] uppercase">Creative Studios</p>
        <div
          className="mx-auto mt-8 h-20 w-20 rounded-full grid place-items-center brief-serif text-2xl"
          style={{ border: `1px solid ${C.green}` }}
        >
          EC
        </div>
        <h1 className="brief-serif mt-8 text-4xl sm:text-5xl">Photoshoot Brief</h1>
        <p className="mx-auto mt-5 max-w-xl text-sm leading-7" style={{ color: C.muted }}>
          This photoshoot brief will break down the overall visual direction we have curated
          for your photoshoot to help guide wardrobe and the overall feel. Everything is meant
          to feel natural and not overdone, so nothing needs to be exact.
        </p>
      </section>

      <section className="grid md:grid-cols-2" style={{ background: C.green, color: "#F4EFE6" }}>
        <div className="p-8 sm:p-10">
          <p className="text-sm leading-7 opacity-90">
            {(concept.paragraphs || []).join(" ")}
          </p>
          <div className="mt-8 grid grid-cols-3 gap-3">
            {(concept.moodWords || []).map((word, index) => (
              <div key={word} className="text-center">
                {mood[index] ? (
                  <img src={mood[index]} alt="" className="h-28 w-full object-cover" />
                ) : (
                  <div className="h-28 bg-white/10" />
                )}
                <p className="brief-serif mt-2 italic text-sm">{word}</p>
              </div>
            ))}
          </div>
        </div>
        <div className="p-8 sm:p-10 flex items-center">
          <div>
            <h2 className="brief-serif text-5xl">Our Concept</h2>
            <p className="brief-serif mt-3 text-2xl italic">{concept.title}</p>
          </div>
        </div>
      </section>

      <section className="grid md:grid-cols-[1.4fr_.8fr] gap-8 p-8 sm:p-12" style={{ background: "#E7D8C8" }}>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
          {shots.map((shot) => (
            <figure key={shot.title}>
              <img src={shot.image || mood[0]} alt="" className="h-36 w-full object-cover" />
              <figcaption className="mt-2 text-xs leading-5">{shot.title}</figcaption>
            </figure>
          ))}
        </div>
        <div className="flex items-end justify-end">
          <h2 className="brief-serif text-5xl">Shot List</h2>
        </div>
      </section>

      <section className="grid md:grid-cols-[.4fr_1.6fr] gap-6 p-8 sm:p-12">
        <h2 className="brief-serif text-5xl">Mood Board</h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {mood.slice(0, 6).map((src, index) => (
            <img
              key={`${src}-${index}`}
              src={src}
              alt=""
              className={`w-full object-cover ${index === 0 ? "col-span-2 h-56" : "h-36"}`}
            />
          ))}
        </div>
      </section>

      <section className="grid md:grid-cols-2 gap-8 p-8 sm:p-12" style={{ borderTop: `1px solid ${C.line}` }}>
        <div>
          <h2 className="brief-serif text-5xl">Color Palette</h2>
          <p className="mt-4 text-sm leading-7" style={{ color: C.muted }}>
            {palette.wardrobeGuidance}
          </p>
        </div>
        <div className="grid grid-cols-2 gap-5">
          {(palette.swatches || []).map((swatch) => (
            <div key={swatch.hex + swatch.name} className="flex items-center gap-3">
              <span className="h-14 w-14 rounded-full" style={{ background: swatch.hex }} />
              <div>
                <p className="text-sm font-medium">{swatch.name}</p>
                <p className="text-xs" style={{ color: C.muted }}>{swatch.hex}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="p-8 sm:p-12" style={{ background: "#EFE7DB" }}>
        <SectionLabel>Wardrobe and prep</SectionLabel>
        <ul className="mt-4 space-y-3 text-sm leading-7">
          {(wardrobe.tips || []).map((tip) => (
            <li key={tip}>{tip}</li>
          ))}
        </ul>
      </section>

      {studio.length ? (
        <section className="p-8 sm:p-12">
          <SectionLabel>From our studio</SectionLabel>
          <div className="mt-5 grid sm:grid-cols-3 gap-4">
            {studio.map((session) => (
              <figure key={session.title}>
                <img src={session.image} alt="" className="h-40 w-full object-cover" />
                <figcaption className="mt-2 text-sm">{session.title}</figcaption>
              </figure>
            ))}
          </div>
        </section>
      ) : null}

      <section className="px-8 py-16 text-center">
        <div
          className="mx-auto max-w-xl rounded-full px-8 py-12"
          style={{ border: `1px solid ${C.line}` }}
        >
          <p className="brief-serif italic text-lg leading-8">{thanks.body}</p>
          <p className="brief-serif mt-6 text-3xl italic">{thanks.signature || "Emma + Eli"}</p>
        </div>
      </section>

      <footer className="px-8 py-10 text-center text-xs" style={{ background: C.green, color: "#F4EFE6" }}>
        <p className="brief-serif text-3xl italic">Emma Cast</p>
        <p className="mt-2 tracking-[0.28em] uppercase">Creative Studios</p>
        <p className="mt-6 opacity-70">@emmacastcreative · hello@eccreativestudios.com</p>
      </footer>
    </article>
  );
}
