import { TemplateGallery } from "@/components/TemplateGallery";

export const maxDuration = 300;

/** Every template in one place: your company's own PowerPoint templates and the ready-made ones. */
export default async function Templates({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string; added?: string; g?: string }> }) {
  return (
    <>
      <div className="head"><div><a href="/home" className="back">← Home</a><h2>Templates</h2>
        <span className="note">Upload your company&apos;s PowerPoint template once and every project can use it, or start from a ready-made template for the kind of deck you need.</span></div></div>
      <TemplateGallery id="" sp={await searchParams} />
    </>
  );
}
