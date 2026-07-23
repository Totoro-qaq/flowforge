import { StudioPage } from "@/features/studio/studio-page";

type ProjectPageProps = {
  params: Promise<{ projectId: string }>;
};

export default async function ProjectPage({ params }: ProjectPageProps) {
  const { projectId } = await params;

  return <StudioPage projectId={projectId} />;
}
