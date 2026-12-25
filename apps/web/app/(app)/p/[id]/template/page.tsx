import { TemplateGallery } from "@/components/TemplateGallery";

export const maxDuration = 300;

/** Step 0: pick a ready-made template for the kind of deck, or use the company's own PowerPoint template. */
export default async function Template({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; err?: string; added?: string; g?: string }> }) {
  const { id } = await params;
  return <TemplateGallery id={id} sp={await searchParams} />;
}
