---
title: "What We Learned Running MCP Servers in Production"
url: https://blog.example.com/mcp-servers-in-production
created: 2026-11-29
tags: [clippings]
---

# What We Learned Running MCP Servers in Production

Posted by the Example Platform team, 12 Nov 2026.

After six months of running thirty internal MCP servers, three problems caused most of our incidents. First, tool descriptions drifted from behaviour, so agents called tools with the wrong arguments. Second, servers held long-lived credentials that no one rotated. Third, there was no audit trail of which agent called which tool.

Our fixes were small. We generate tool descriptions from the code's type signatures. We moved credentials to short-lived tokens issued per session. We log every tool call with agent identity, arguments and result size to one central store.

We also learned to rate-limit by agent, not by server, because a single looping agent took down a shared server twice. The post ends with a checklist for teams adopting MCP.
