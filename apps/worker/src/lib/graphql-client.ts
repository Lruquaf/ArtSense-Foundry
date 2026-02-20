import { GraphQLClient } from 'graphql-request';

export interface GraphQLConfig {
  subgraphUrl: string;
  apiKey?: string;
}

export class SubgraphClient {
  private client: GraphQLClient;

  constructor(config: GraphQLConfig) {
    const headers: Record<string, string> = {};
    if (config.apiKey) {
      headers['Authorization'] = `Bearer ${config.apiKey}`;
    }
    
    this.client = new GraphQLClient(config.subgraphUrl, {
      headers,
    });
  }

  /**
   * Factory'den yeni oluşturulan kontratları sorgula
   */
  async getNewArtSenseContracts(
    fromBlock?: number,
    toBlock?: number
  ): Promise<Array<{
    id: string;
    address: string;
    createdAt: number;
    createdAtBlock: number;
    deployer: string;
  }>> {
    // Build where clause dynamically based on provided parameters
    const whereConditions: string[] = [];
    if (fromBlock !== undefined) {
      whereConditions.push(`blockNumber_gte: $fromBlock`);
    }
    if (toBlock !== undefined) {
      whereConditions.push(`blockNumber_lte: $toBlock`);
    }
    
    const whereClause = whereConditions.length > 0 
      ? `where: { ${whereConditions.join(', ')} }`
      : '';

    // Build variable declarations dynamically
    const variableDeclarations: string[] = [];
    if (fromBlock !== undefined) variableDeclarations.push('$fromBlock: BigInt');
    if (toBlock !== undefined) variableDeclarations.push('$toBlock: BigInt');
    
    const variablesDeclaration = variableDeclarations.length > 0
      ? `(${variableDeclarations.join(', ')})`
      : '';

    const query = `
      query GetNewContracts${variablesDeclaration} {
        factoryEvents(
          ${whereClause}
          orderBy: blockNumber
          orderDirection: asc
        ) {
          id
          artSenseAddress
          deployer
          blockNumber
          blockTimestamp
        }
      }
    `;

    const variables: any = {};
    if (fromBlock !== undefined) variables.fromBlock = fromBlock.toString();
    if (toBlock !== undefined) variables.toBlock = toBlock.toString();

    const data = await this.client.request(query, variables);
    return (data.factoryEvents || []).map((e: any) => ({
      id: e.artSenseAddress,
      address: e.artSenseAddress,
      createdAt: Number(e.blockTimestamp),
      createdAtBlock: Number(e.blockNumber),
      deployer: e.deployer,
    }));
  }

  /**
   * Belirli bir kontratın event'lerini sorgula
   */
  async getContractEvents(
    contractAddress: string,
    options: {
      fromBlock?: number;
      toBlock?: number;
      eventTypes?: string[];
      limit?: number;
      skip?: number;
    } = {}
  ): Promise<Array<{
    id: string;
    type: string;
    contractAddress: string;
    transactionHash: string;
    blockNumber: number;
    blockTimestamp: number;
    logIndex: number;
    args: Record<string, unknown>;
  }>> {
    const { fromBlock, toBlock, eventTypes, limit = 1000, skip = 0 } = options;

    let whereClause = `contractAddress: "${contractAddress.toLowerCase()}"`;
    
    if (fromBlock !== undefined) {
      whereClause += `, blockNumber_gte: "${fromBlock}"`;
    }
    if (toBlock !== undefined) {
      whereClause += `, blockNumber_lte: "${toBlock}"`;
    }
    if (eventTypes && eventTypes.length > 0) {
      const typesFilter = eventTypes.map(t => `"${t}"`).join(', ');
      whereClause += `, type_in: [${typesFilter}]`;
    }

    const query = `
      query GetContractEvents($limit: Int, $skip: Int) {
        events(
          where: { ${whereClause} }
          orderBy: blockNumber
          orderDirection: desc
          first: $limit
          skip: $skip
        ) {
          id
          type
          contractAddress
          transactionHash
          blockNumber
          blockTimestamp
          logIndex
          args
        }
      }
    `;

    const data = await this.client.request(query, { limit, skip });
    
    return (data.events || []).map((e: any) => ({
      id: e.id,
      type: e.type,
      contractAddress: e.contractAddress,
      transactionHash: e.transactionHash,
      blockNumber: Number(e.blockNumber),
      blockTimestamp: Number(e.blockTimestamp),
      logIndex: e.logIndex,
      args: JSON.parse(e.args || '{}'),
    }));
  }

  /**
   * Tüm kontratların son event'lerini sorgula (polling için)
   */
  async getLatestEvents(
    lastProcessedBlock: number,
    limit: number = 1000
  ): Promise<Array<{
    id: string;
    type: string;
    contractAddress: string;
    transactionHash: string;
    blockNumber: number;
    blockTimestamp: number;
    logIndex: number;
    args: Record<string, unknown>;
  }>> {
    const query = `
      query GetLatestEvents($lastBlock: BigInt, $limit: Int) {
        events(
          where: { blockNumber_gt: $lastBlock }
          orderBy: blockNumber
          orderDirection: asc
          first: $limit
        ) {
          id
          type
          contractAddress
          transactionHash
          blockNumber
          blockTimestamp
          logIndex
          args
        }
      }
    `;

    const data = await this.client.request(query, {
      lastBlock: lastProcessedBlock.toString(),
      limit,
    });

    return (data.events || []).map((e: any) => ({
      id: e.id,
      type: e.type,
      contractAddress: e.contractAddress,
      transactionHash: e.transactionHash,
      blockNumber: Number(e.blockNumber),
      blockTimestamp: Number(e.blockTimestamp),
      logIndex: e.logIndex,
      args: JSON.parse(e.args || '{}'),
    }));
  }
}
