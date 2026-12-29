import Image from "next/image";

/** Decorative: the name is always written next to it. */
export function Cover({
  src,
  name,
  className,
}: {
  src: string | null;
  name: string;
  className: string;
}) {
  return (
    <div
      className={`relative grid shrink-0 place-items-center overflow-hidden bg-foreground/10 text-foreground/50 ${className}`}
    >
      {src ? (
        <Image src={src} alt="" fill unoptimized className="object-cover" />
      ) : (
        <span aria-hidden>{[...name][0]?.toUpperCase()}</span>
      )}
    </div>
  );
}
