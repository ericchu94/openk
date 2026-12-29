import { redirect } from "next/navigation";
import { Suspense } from "react";
import { StartOrJoin } from "@/app/start-or-join";
import { cleanRoomCode } from "@/lib/room-code";
import { getRoom } from "@/lib/rooms";
import { RememberRoom } from "./remember-room";

export default function RoomLayout({ children, params }: LayoutProps<"/r/[room]">) {
  return (
    <Suspense fallback={null}>
      <Room params={params}>{children}</Room>
    </Suspense>
  );
}

async function Room({ children, params }: LayoutProps<"/r/[room]">) {
  const { room } = await params;
  const code = cleanRoomCode(room);
  if (code !== room && (await getRoom(code))) redirect(`/r/${code}`);
  if (!(await getRoom(room))) {
    return (
      <StartOrJoin message="There is no room with this code. Rooms are deleted after a week without use." />
    );
  }
  return (
    <>
      <RememberRoom code={room} />
      {children}
    </>
  );
}
