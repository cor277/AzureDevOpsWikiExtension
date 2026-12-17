import * as React from "react";
import { UserRef } from "../services/models";
import { initials } from "./util";

function colorFor(id: string) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 360;
  return `hsl(${h}, 55%, 42%)`;
}

export function Avatar(props: { user: UserRef }) {
  return (
    <span className="wr-avatar" style={{ background: colorFor(props.user.id) }} title={props.user.name}>
      {initials(props.user.name)}
    </span>
  );
}
