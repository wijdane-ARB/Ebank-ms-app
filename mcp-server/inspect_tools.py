"""Découverte MCP sans afficher la clé de service ni les données bancaires."""
import argparse
import asyncio
import os

import httpx
from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client


async def inspect_tools(endpoint, secret, telegram_user_id):
    if len(secret) < 24:
        raise SystemExit("MCP_BOT_SECRET doit être renseigné localement.")
    async with httpx.AsyncClient(headers={"Authorization": f"Bearer {secret}"}, trust_env=False) as client:
        async with streamable_http_client(endpoint, http_client=client) as (rx, tx, _):
            async with ClientSession(rx, tx) as session:
                version = (await session.initialize()).protocolVersion
                tools = (await session.list_tools()).tools
                print(f"MCP {version} — outils découverts :")
                for tool in tools:
                    print("  -", tool.name)
                if telegram_user_id is None:
                    return 0
                result = await session.call_tool(
                    "list_my_credit_requests", {"telegramUserId": telegram_user_id})
                data = result.structuredContent or {}
                if result.isError or data.get("ok") is not True:
                    print("Invocation refusée ou indisponible ; vérifiez l’association de démonstration.")
                    return 1
                print("Invocation réussie ; demandes retournées :", len(data.get("data", [])))
                return 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--telegram-user-id", type=int, help="identifiant numérique associé, données de démo uniquement")
    args = parser.parse_args()
    raise SystemExit(asyncio.run(inspect_tools(os.getenv("MCP_INSPECT_URL", "http://127.0.0.1:8062/mcp"),
                                              os.getenv("MCP_BOT_SECRET", ""), args.telegram_user_id)))
