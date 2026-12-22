import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";
import { Checkbox } from "../../components/Checkbox/Checkbox.tsx";
import { useState } from "react";

export function AgentAccessDialog() {
  const c = useStudio(),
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
      {!c.agentSettings ? (
        <p>Use the main desktop window to grant access.</p>
      ) : c.grant ? (
        <>
          <p>
            Enabled until revoked, the project changes or Studio exits. Keep
            this local socket path private.
          </p>
          <code className="agent-connection-command">
            --connect "{c.grant.path}"
          </code>
          <p>Allowed · {c.grant.scopes.join(", ")}</p>
          <Button onClick={() => c.agentSettings(null)}>Revoke access</Button>
        </>
      ) : !c.project ? (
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
                  checked ? [...scopes, key] : scopes.filter((x) => x !== key),
                )
              }
            >
              {label}
            </Checkbox>
          ))}
          <Button onClick={() => c.agentSettings(scopes)}>
            Enable local session
          </Button>
        </>
      )}
      <h4>Recent actions</h4>
      {c.agentLog?.map((x, i) => (
        <small key={i}>{x}</small>
      ))}
      {!c.agentLog?.length && <p>No client actions yet</p>}
    </>
  );
}
