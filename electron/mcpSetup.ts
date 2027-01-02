/** The commands that add LatexDo's MCP server to an agent. */

export interface McpLaunch {
  /** The LatexDo program, which can also run as plain Node.js. */
  executable: string;
  script: string;
  platform: NodeJS.Platform;
}

export function mcpSetupCommands({ executable, script, platform }: McpLaunch): {
  claude: string;
  codex: string;
} {
  const quote = (value: string) =>
    platform === "win32"
      ? `"${value}"`
      : /^[\w@%+=:,./-]+$/.test(value)
        ? value
        : `'${value.replaceAll("'", "'\\''")}'`;
  const launch = `${quote(executable)} ${quote(script)}`;
  const environment = "ELECTRON_RUN_AS_NODE=1";
  return {
    claude: `claude mcp add latexdo --scope user -e ${environment} -- ${launch}`,
    codex: `codex mcp add latexdo --env ${environment} -- ${launch}`,
  };
}
