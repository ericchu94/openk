import { imageResponse } from "@/lib/image-response";
import { getSource } from "@/lib/sources";

/** Serves a source's images through our server, which keeps API keys private. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ source: string; id: string }> },
) {
  const { source, id } = await params;
  const image = await getSource(source)
    ?.image(id)
    .catch((error) => {
      console.error(error);
      return null;
    });
  return imageResponse(image ?? null);
}
