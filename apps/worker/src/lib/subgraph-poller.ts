import { SubgraphClient } from './graphql-client.js';
import { 
  addBatchFromBackfill, 
  getMaxBlockNumber,
  getKnownContracts,
  addKnownContract,
  updateLastProcessedBlock,
  type ParsedEvent 
} from '@fragmented-art/db';
import { emitNewEvents } from './sse-emitter.js';
import { checkEventAlert } from './event-alerts.js';

export interface SubgraphPollerConfig {
  subgraphUrl: string;
  pollIntervalMs: number;
  batchSize: number;
  apiKey?: string;
}

export class SubgraphPoller {
  private client: SubgraphClient;
  private config: SubgraphPollerConfig;
  private lastProcessedBlock: number = 0;
  private isRunning: boolean = false;
  private pollInterval?: NodeJS.Timeout;
  private knownContracts: Set<string> = new Set();

  constructor(config: SubgraphPollerConfig) {
    this.config = config;
    this.client = new SubgraphClient({
      subgraphUrl: config.subgraphUrl,
      apiKey: config.apiKey,
    });
  }

  /**
   * Son işlenen block numarasını DB'den al
   */
  async initialize(): Promise<void> {
    // DB'den en yüksek block numarasını al
    const maxBlock = await getMaxBlockNumber();
    this.lastProcessedBlock = maxBlock || 0;
    
    console.log(`[subgraph] Initialized. Last processed block: ${this.lastProcessedBlock}`);
    
    // Bilinen kontratları yükle
    await this.loadKnownContracts();
  }

  /**
   * Bilinen kontratları DB'den yükle
   */
  private async loadKnownContracts(): Promise<void> {
    const contracts = await getKnownContracts();
    contracts.forEach(c => this.knownContracts.add(c.toLowerCase()));
    console.log(`[subgraph] Loaded ${this.knownContracts.size} known contracts`);
  }

  /**
   * Yeni kontratları kontrol et ve ekle
   */
  private async checkForNewContracts(): Promise<void> {
    try {
      const newContracts = await this.client.getNewArtSenseContracts(
        this.lastProcessedBlock
      );

      for (const contract of newContracts) {
        const address = contract.address.toLowerCase();
        if (!this.knownContracts.has(address)) {
          console.log(`[subgraph] New contract detected: ${address}`);
          this.knownContracts.add(address);
          
          // DB'ye kaydet
          await addKnownContract(address, {
            createdAt: contract.createdAt,
            createdAtBlock: contract.createdAtBlock,
            creator: contract.deployer,
          });
        }
      }
    } catch (error) {
      console.error('[subgraph] Error checking for new contracts:', error);
    }
  }

  /**
   * Yeni event'leri poll et ve işle
   */
  async poll(): Promise<number> {
    if (this.isRunning) {
      console.log('[subgraph] Poll already running, skipping...');
      return 0;
    }

    this.isRunning = true;
    let processedCount = 0;

    try {
      // Yeni kontratları kontrol et
      await this.checkForNewContracts();

      // Yeni event'leri al
      const events = await this.client.getLatestEvents(
        this.lastProcessedBlock,
        this.config.batchSize
      );

      if (events.length === 0) {
        return 0;
      }

      // ParsedEvent formatına dönüştür
      const parsedEvents: ParsedEvent[] = events.map(e => ({
        id: e.id,
        type: e.type as any,
        contractAddress: e.contractAddress,
        transactionHash: e.transactionHash.toLowerCase() as `0x${string}`,
        blockNumber: e.blockNumber,
        blockTimestamp: e.blockTimestamp,
        logIndex: e.logIndex,
        args: e.args,
      }));

      // DB'ye kaydet
      const storedCount = await addBatchFromBackfill(parsedEvents, {
        onInserted: (event) => {
          emitNewEvents([event]);
          checkEventAlert(event).catch((err) =>
            console.error('[subgraph] Event alert error:', err)
          );
        },
      });

      // Son işlenen block'u güncelle
      if (events.length > 0) {
        const maxBlock = Math.max(...events.map(e => e.blockNumber));
        this.lastProcessedBlock = maxBlock;
        
        // DB'ye kaydet
        await updateLastProcessedBlock(maxBlock);
      }

      processedCount = storedCount;
      console.log(
        `[subgraph] Processed ${processedCount} events. Last block: ${this.lastProcessedBlock}`
      );
    } catch (error) {
      console.error('[subgraph] Poll error:', error);
      throw error;
    } finally {
      this.isRunning = false;
    }

    return processedCount;
  }

  /**
   * Poller'ı başlat
   */
  start(): void {
    if (this.pollInterval) {
      console.warn('[subgraph] Poller already started');
      return;
    }

    console.log(
      `[subgraph] Starting poller. Interval: ${this.config.pollIntervalMs}ms`
    );

    // İlk poll'u hemen yap
    this.poll().catch((err) => {
      console.error('[subgraph] Initial poll error:', err);
    });

    // Periyodik poll
    this.pollInterval = setInterval(() => {
      this.poll().catch((err) => {
        console.error('[subgraph] Periodic poll error:', err);
      });
    }, this.config.pollIntervalMs);
  }

  /**
   * Poller'ı durdur
   */
  stop(): void {
    if (this.pollInterval) {
      clearInterval(this.pollInterval);
      this.pollInterval = undefined;
      console.log('[subgraph] Poller stopped');
    }
  }
}
