// The name at the top left of a header that changes with who is signed in. A
// signed-in Member reads the name of the place they signed in to; a Visitor
// reads The Lobby. It leads to that place's own address, not to /, which would
// cost another request. On The VIP Lobby itself the name is the page you are on.
export function Identity({ member, current = false }: { member: boolean; current?: boolean }) {
  return (
    <a className="identity identity-compact" href={member ? "/vip" : "/lobby"} aria-current={current ? "page" : undefined}>
      {member ? "The VIP Lobby" : "The Lobby"}
    </a>
  );
}
