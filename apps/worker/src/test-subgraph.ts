/**
 * Subgraph entegrasyonunu test etmek için basit bir script
 * Kullanım: npx tsx src/test-subgraph.ts
 */
import "dotenv/config";
import { SubgraphClient } from "./lib/graphql-client.js";

async function testSubgraph() {
  const subgraphUrl = process.env.SUBGRAPH_URL;
  
  if (!subgraphUrl) {
    console.error("❌ SUBGRAPH_URL environment variable not set");
    process.exit(1);
  }

  console.log(`🔍 Testing subgraph connection: ${subgraphUrl}\n`);

  const client = new SubgraphClient({
    subgraphUrl,
    apiKey: process.env.SUBGRAPH_API_KEY,
  });

  try {
    // Test 1: Meta bilgisi (subgraph sync durumu)
    console.log("📊 Test 1: Checking subgraph metadata...");
    const metaQuery = `
      query {
        _meta {
          block {
            number
            hash
          }
          deployment
          hasIndexingErrors
        }
      }
    `;
    
    // GraphQL client'ı direkt kullanarak meta sorgusu
    const { GraphQLClient } = await import('graphql-request');
    const gqlClient = new GraphQLClient(subgraphUrl, {
      headers: process.env.SUBGRAPH_API_KEY ? {
        'Authorization': `Bearer ${process.env.SUBGRAPH_API_KEY}`
      } : {}
    });
    
    try {
      const meta = await gqlClient.request(metaQuery);
      console.log("✅ Subgraph is accessible");
      console.log(`   Block: ${meta._meta?.block?.number || 'N/A'}`);
      console.log(`   Has errors: ${meta._meta?.hasIndexingErrors || false}\n`);
    } catch (error: any) {
      console.log("⚠️  Meta query failed (might be normal):", error.message);
    }

    // Test 2: Factory events sorgusu
    console.log("📊 Test 2: Querying factory events...");
    const contracts = await client.getNewArtSenseContracts();
    console.log(`✅ Found ${contracts.length} ArtSense contracts`);
    if (contracts.length > 0) {
      console.log("   Latest contracts:");
      contracts.slice(0, 3).forEach((c, i) => {
        console.log(`   ${i + 1}. ${c.address} (created at block ${c.createdAtBlock})`);
      });
    }
    console.log();

    // Test 3: Latest events sorgusu
    console.log("📊 Test 3: Querying latest events...");
    const events = await client.getLatestEvents(0, 10);
    console.log(`✅ Found ${events.length} events`);
    if (events.length > 0) {
      console.log("   Latest events:");
      events.slice(0, 5).forEach((e, i) => {
        console.log(`   ${i + 1}. ${e.type} @ block ${e.blockNumber} (${e.contractAddress.substring(0, 10)}...)`);
      });
    }

    console.log("\n✅ All tests passed! Subgraph integration is working.");
  } catch (error: any) {
    console.error("\n❌ Test failed:", error.message);
    if (error.response) {
      console.error("   Response:", JSON.stringify(error.response, null, 2));
    }
    process.exit(1);
  }
}

testSubgraph().catch((e) => {
  console.error("Fatal error:", e);
  process.exit(1);
});
