export const imageResponse = (image: Buffer | null) =>
  image
    ? new Response(new Uint8Array(image), {
        headers: {
          "Content-Type": "image/jpeg",
          "Cache-Control": "private, max-age=86400",
        },
      })
    : new Response("Not found", { status: 404 });
