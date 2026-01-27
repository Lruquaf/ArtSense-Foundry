import { type ThirdwebClient } from "thirdweb";
export type HexAddress = `0x${string}`;
export declare function getArtSenseV2Contract(opts: {
    client: ThirdwebClient;
    alchemyApiKey: string;
    address?: HexAddress;
}): Readonly<import("thirdweb").ContractOptions<any, `0x${string}`>>;
/**
 * Minimal ERC20 contract wrapper (symbol/decimals/balanceOf için).
 * ABI’yı ayrıca taşımak istersen burada minimal abi ekleyebilirsin.
 */
export declare const ERC20_MIN_ABI: readonly [{
    readonly type: "function";
    readonly name: "symbol";
    readonly stateMutability: "view";
    readonly inputs: readonly [];
    readonly outputs: readonly [{
        readonly name: "";
        readonly type: "string";
    }];
}, {
    readonly type: "function";
    readonly name: "decimals";
    readonly stateMutability: "view";
    readonly inputs: readonly [];
    readonly outputs: readonly [{
        readonly name: "";
        readonly type: "uint8";
    }];
}, {
    readonly type: "function";
    readonly name: "balanceOf";
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly name: "owner";
        readonly type: "address";
    }];
    readonly outputs: readonly [{
        readonly name: "";
        readonly type: "uint256";
    }];
}];
export declare function getErc20Contract(opts: {
    client: ThirdwebClient;
    alchemyApiKey: string;
    token: HexAddress;
}): Readonly<import("thirdweb").ContractOptions<readonly [{
    readonly type: "function";
    readonly name: "symbol";
    readonly stateMutability: "view";
    readonly inputs: readonly [];
    readonly outputs: readonly [{
        readonly name: "";
        readonly type: "string";
    }];
}, {
    readonly type: "function";
    readonly name: "decimals";
    readonly stateMutability: "view";
    readonly inputs: readonly [];
    readonly outputs: readonly [{
        readonly name: "";
        readonly type: "uint8";
    }];
}, {
    readonly type: "function";
    readonly name: "balanceOf";
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly name: "owner";
        readonly type: "address";
    }];
    readonly outputs: readonly [{
        readonly name: "";
        readonly type: "uint256";
    }];
}], `0x${string}`>>;
