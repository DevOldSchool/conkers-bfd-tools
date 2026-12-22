import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";
import { Checkbox } from "../../components/Checkbox/Checkbox.tsx";
import { useState } from "react";

export function AgentAccessDialog() {
  const studio = useStudio(),
    [scopes, set] = useState(["inspect"]);
  return (
    <>
      <p>
        The offline MCP server comes with the Conker Studio source code, not the
        installed app. Download the source, run <code>npm ci</code> in its
        conker-studio folder, then start the server there with your US ROM.
      </p>
      <code>npm run --silent mcp -- --rom &lt;file&gt;</code>
      <h4>Optional desktop attachment</h4>
      {!studio.agentSettings ? (
        <p>Use the main desktop window to grant access.</p>
      ) : studio.grant ? (
        <>
          <p>
            Enabled until revoked, the project changes or Studio exits. Keep
            this local socket path private.
          </p>
          <code className="agent-connection-command">
            --connect "{studio.grant.path}"
          </code>
          <p>Allowed · {studio.grant.scopes.join(", ")}</p>
          <Button onClick={() => studio.agentSettings(null)}>
            Revoke access
          </Button>
        </>
      ) : !studio.project ? (
        <p>Open a project to enable local attachment.</p>
      ) : (
        <>
          <p>
            Allow local clients using the session socket to inspect this project
            and its managed assets. Additional permissions are optional.
            Available on Unix systems.
          </p>
          {Object.entries({
            control: "Select and frame assets",
            capture: "Export viewport pixels",
            write: "Edit, undo and save this project",
          }).map(([key, label]) => (
            <Checkbox
              key={key}
              checked={scopes.includes(key)}
              onChange={(checked) =>
                set(
                  checked
                    ? [...scopes, key]
                    : scopes.filter((scope) => scope !== key),
                )
              }
            >
              {label}
            </Checkbox>
          ))}
          <Button onClick={() => studio.agentSettings(scopes)}>
            Enable local session
          </Button>
        </>
      )}
      <h4>Recent actions</h4>
      {studio.agentLog?.map((entry, i) => (
        <small key={i}>{entry}</small>
      ))}
      {!studio.agentLog?.length && <p>No client actions yet</p>}
    </>
  );
}
