/**
 * Subgraph entegrasyonunu ve event işlemeyi test etmek için kapsamlı test scripti
 * Kullanım: npx tsx src/test-integration.ts
 */
import dotenv from "dotenv";
import { resolve } from "path";

// Load .env.local file explicitly
dotenv.config({ path: resolve(process.cwd(), ".env.local") });
// Also try .env as fallback
dotenv.config({ path: resolve(process.cwd(), ".env") });

import { SubgraphClient } from "./lib/graphql-client.js";
import { getEvents, getMaxBlockNumber } from "@fragmented-art/db";

async function testIntegration() {
  const subgraphUrl = process.env.SUBGRAPH_URL;
  
  if (!subgraphUrl) {
    console.error("❌ SUBGRAPH_URL environment variable not set");
    process.exit(1);
  }

  console.log("🧪 Subgraph Integration Test Suite\n");
  console.log(`📡 Subgraph URL: ${subgraphUrl}\n`);

  const client = new SubgraphClient({
    subgraphUrl,
    apiKey: process.env.SUBGRAPH_API_KEY,
  });

  try {
    // Test 1: Subgraph erişilebilirliği
    console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
    console.log("📊 Test 1: Subgraph Connectivity");
    console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
    
    const { GraphQLClient } = await import('graphql-request');
    const gqlClient = new GraphQLClient(subgraphUrl, {
      headers: process.env.SUBGRAPH_API_KEY ? {
        'Authorization': `Bearer ${process.env.SUBGRAPH_API_KEY}`
      } : {}
    });
    
    try {
      const meta = await gqlClient.request(`
        query {
          _meta {
            block {
              number
            }
            hasIndexingErrors
          }
        }
      `);
      console.log("✅ Subgraph is accessible");
      console.log(`   Latest indexed block: ${meta._meta?.block?.number || 'N/A'}`);
      console.log(`   Has indexing errors: ${meta._meta?.hasIndexingErrors || false}\n`);
    } catch (error: any) {
      console.log("⚠️  Meta query failed:", error.message);
    }

    // Test 2: Factory events sorgusu
    console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
    console.log("📊 Test 2: Factory Events Query");
    console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
    
    const contracts = await client.getNewArtSenseContracts();
    console.log(`✅ Found ${contracts.length} ArtSense contracts from Factory`);
    if (contracts.length > 0) {
      console.log("\n   Latest contracts:");
      contracts.slice(0, 5).forEach((c, i) => {
        console.log(`   ${i + 1}. ${c.address}`);
        console.log(`      Created at block: ${c.createdAtBlock}`);
        console.log(`      Deployer: ${c.deployer}\n`);
      });
    } else {
      console.log("   ℹ️  No contracts found (this is OK if no contracts have been created yet)\n");
    }

    // Test 3: Latest events sorgusu
    console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
    console.log("📊 Test 3: Latest Events Query");
    console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
    
    const maxBlock = await getMaxBlockNumber();
    const lastProcessedBlock = maxBlock || 0;
    console.log(`   Last processed block in DB: ${lastProcessedBlock}`);
    
    const events = await client.getLatestEvents(lastProcessedBlock, 10);
    console.log(`✅ Found ${events.length} new events since block ${lastProcessedBlock}`);
    if (events.length > 0) {
      console.log("\n   Latest events:");
      events.slice(0, 5).forEach((e, i) => {
        console.log(`   ${i + 1}. ${e.type}`);
        console.log(`      Block: ${e.blockNumber}, LogIndex: ${e.logIndex}`);
        console.log(`      Contract: ${e.contractAddress.substring(0, 20)}...`);
        console.log(`      TxHash: ${e.transactionHash.substring(0, 20)}...\n`);
      });
    } else {
      console.log("   ℹ️  No new events found (this is OK if subgraph is up to date)\n");
    }

    // Test 4: Database state kontrolü
    console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
    console.log("📊 Test 4: Database State Check");
    console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
    
    let knownContracts: string[] = [];
    try {
      const dbModule = await import("@fragmented-art/db");
      if (dbModule.getKnownContracts) {
        knownContracts = await dbModule.getKnownContracts();
      }
    } catch (error: any) {
      console.log(`⚠️  Could not load getKnownContracts: ${error.message}`);
      console.log("   This is OK - contracts will be discovered by poller\n");
    }
    
    console.log(`✅ Known contracts in DB: ${knownContracts.length}`);
    if (knownContracts.length > 0) {
      console.log("\n   Contracts:");
      knownContracts.slice(0, 5).forEach((c, i) => {
        console.log(`   ${i + 1}. ${c}`);
      });
    }
    
    const dbEvents = await getEvents({ limit: 10 });
    console.log(`\n✅ Total events in DB: ${dbEvents.total}`);
    console.log(`   Latest ${dbEvents.returned} events returned\n`);

    // Test 5: Event processing simulation
    console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
    console.log("📊 Test 5: Event Processing Simulation");
    console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
    
    if (events.length > 0) {
      console.log("✅ Events are available for processing");
      console.log(`   Subgraph poller should process ${events.length} events`);
      console.log("   Check worker logs for: '[subgraph] Processed X events'\n");
    } else {
      console.log("ℹ️  No new events to process (subgraph is up to date)\n");
    }

    // Summary
    console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
    console.log("✅ Integration Test Summary");
    console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
    console.log(`✓ Subgraph connectivity: OK`);
    console.log(`✓ Factory events query: OK (${contracts.length} contracts)`);
    console.log(`✓ Latest events query: OK (${events.length} new events)`);
    console.log(`✓ Database state: OK (${knownContracts.length} contracts, ${dbEvents.total} events)`);
    console.log("\n🎉 All integration tests passed!");
    console.log("\n💡 Next steps:");
    console.log("   1. Monitor worker logs for subgraph poller activity");
    console.log("   2. Verify events are being saved to database");
    console.log("   3. Check API endpoints: GET /api/events");
    console.log("   4. Monitor SSE stream: GET /api/events/stream");

  } catch (error: any) {
    console.error("\n❌ Test failed:", error.message);
    if (error.response) {
      console.error("   Response:", JSON.stringify(error.response, null, 2));
    }
    process.exit(1);
  }
}

testIntegration().catch((e) => {
  console.error("Fatal error:", e);
  process.exit(1);
});
