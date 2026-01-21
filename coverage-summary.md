Compiling 68 files with Solc 0.8.30
Solc 0.8.30 finished in 13.11s
Compiler run successful!
Analysing contracts...
Running tests...

Ran 19 tests for test/unit/ArtSenseV2Optimized/ProceedsAndWithdraw.t.sol:ArtSenseV2ProceedsWithdrawFlow
[PASS] test_deposit_onlyOwner() (gas: 17157)
[PASS] test_deposit_reverts_ifAllowanceInsufficient() (gas: 35149)
[PASS] test_deposit_transfersERC20() (gas: 59111)
[PASS] test_deposit_zero_reverts() (gas: 17262)
[PASS] test_payProceeds_offchain_setsStatus_noERC20Transfer() (gas: 156832)
[PASS] test_payProceeds_onchain_reverts_insufficientBalance_andRollsBackStatus() (gas: 175368)
[PASS] test_payProceeds_onchain_transfersAndSetsStatus() (gas: 163866)
[PASS] test_payProceeds_onlyOwner() (gas: 54553)
[PASS] test_payProceeds_reverts_afterDueDate_ifProceedsNotSet() (gas: 28306)
[PASS] test_payProceeds_reverts_beforeDueDate_evenIfProceedsSet() (gas: 48824)
[PASS] test_payProceeds_reverts_forNonexistentToken() (gas: 59264)
[PASS] test_payProceeds_reverts_ifAlreadyPaid() (gas: 89205)
[PASS] test_setBaseTokenURIs_withSupply_emitsBatchMetadataUpdate() (gas: 39412)
[PASS] test_tokenURI_switchesToFinalAfterProceedsPaid() (gas: 115423)
[PASS] test_withdraw_onlyOwner() (gas: 24406)
[PASS] test_withdraw_reverts_beforeOrAtDueDate_refundOngoing() (gas: 30473)
[PASS] test_withdraw_reverts_insufficientBalance() (gas: 40791)
[PASS] test_withdraw_reverts_zeroAddress() (gas: 24036)
[PASS] test_withdraw_transfersERC20_afterDueDate() (gas: 70510)
Suite result: ok. 19 passed; 0 failed; 0 skipped; finished in 1.34s (7.99ms CPU time)

Ran 12 tests for test/unit/ArtSenseV2Optimized/Refund.t.sol:ArtSenseV2RefundFlow
[PASS] test_inventorySale_afterRefund_purchaseUsesInventory_noMintCountersChange() (gas: 1250361)
[PASS] test_refundForWeb2User_happyPath_movesTokenToContract_zeroesSalePrice_noUSDCTransfer() (gas: 2037684)
[PASS] test_refundForWeb2User_onlyOwner() (gas: 997565)
[PASS] test_refundForWeb2User_reverts_afterDueDate() (gas: 1007872)
[PASS] test_refundForWeb2User_reverts_ifNotRefundable() (gas: 88902)
[PASS] test_refund_happyPath_transfersTokenToContract_updatesInventory_andPaysUSDC() (gas: 2044108)
[PASS] test_refund_reverts_afterDueDate() (gas: 1001895)
[PASS] test_refund_reverts_ifCallerNotOwner() (gas: 1036937)
[PASS] test_refund_reverts_ifContractHasInsufficientUSDC_andIsAtomic() (gas: 3019435)
[PASS] test_refund_reverts_ifNotApproved() (gas: 1033675)
[PASS] test_refund_reverts_ifNotRefundable_salePriceZero() (gas: 117121)
[PASS] test_refund_reverts_whenPaused() (gas: 1007156)
Suite result: ok. 12 passed; 0 failed; 0 skipped; finished in 1.37s (75.46ms CPU time)

Ran 18 tests for test/unit/ArtSenseV2Optimized/Purchase.t.sol:Purchase
[PASS] test_purchaseForWeb2User_appliesDueDateRule_likePurchase() (gas: 25618)
[PASS] test_purchaseForWeb2User_appliesWalletLimit_likePurchase() (gas: 166899)
[PASS] test_purchaseForWeb2User_doesNotTransferERC20_butUpdatesSupply() (gas: 167240)
[PASS] test_purchaseForWeb2User_onlyOwner() (gas: 19461)
[PASS] test_purchaseForWeb2User_reverts_zeroAddress() (gas: 17794)
[PASS] test_purchaseForWeb2User_reverts_zeroQuantity() (gas: 20148)
[PASS] test_purchase_allows_excludedWallet_toExceedMaxPerWallet() (gas: 274539)
[PASS] test_purchase_reverts_ifAllowanceOrBalanceInsufficient() (gas: 148378)
[PASS] test_purchase_reverts_walletLimitExceeded_forNonExcluded() (gas: 34443)
[PASS] test_purchase_reverts_whenDueDatePassed() (gas: 26060)
[PASS] test_purchase_reverts_whenPaused() (gas: 28200)
[PASS] test_purchase_reverts_whenPublicSoldOut_forMintPortion() (gas: 59912)
[PASS] test_purchase_reverts_whenSaleOff() (gas: 23744)
[PASS] test_purchase_reverts_whenSoldOut_sanity() (gas: 2478364)
[PASS] test_purchase_reverts_zeroQuantity() (gas: 20176)
[PASS] test_purchase_transfersUSDC_andIncrementsPublicMinted() (gas: 243455)
[PASS] test_tierPricing_boundary_preSaleToOpenSale_salePriceRecordedCorrectly() (gas: 2569537)
[PASS] test_tierPricing_splitPurchase_costMatches_prePlusOpen() (gas: 1325587)
Suite result: ok. 18 passed; 0 failed; 0 skipped; finished in 1.37s (24.31ms CPU time)

Ran 5 tests for test/unit/ArtSenseV2Optimized/OwnerMint.t.sol:OwnerMint
[PASS] test_ownerMint_happyPath_incrementsStateAndEmits() (gas: 147741)
[PASS] test_ownerMint_onlyOwner_revertsForNonOwner() (gas: 16864)
[PASS] test_ownerMint_reserveExceeded_reverts() (gas: 24624)
[PASS] test_ownerMint_zeroQuantity_reverts() (gas: 17290)
[PASS] test_setBaseTokenURIs_withSupply_emitsBatchMetadataUpdate() (gas: 190221)
Suite result: ok. 5 passed; 0 failed; 0 skipped; finished in 1.38s (2.24ms CPU time)

Ran 9 tests for test/unit/ArtSenseV2Optimized/Transfer.t.sol:ArtSenseV2TransferRestrictionsSuite
[PASS] test_newOwnerCannotForward_evenIfReceivedFromOwner() (gas: 74010)
[PASS] test_ownerCanTransferOwnReserveToken_anytime() (gas: 73840)
[PASS] test_purchase_usesRefundedInventory_andBuyerCannotForward() (gas: 279816)
[PASS] test_refund_movesTokenToContract_andUserStillCannotTransfer() (gas: 201936)
[PASS] test_userCannotTransferToAnotherAddress_afterPurchase_safeTransferFrom() (gas: 24522)
[PASS] test_userCannotTransferToAnotherAddress_afterPurchase_transferFrom() (gas: 24177)
[PASS] test_userCannotTransferToContractDirectly_withoutRefundFlow() (gas: 22367)
[PASS] test_userCannotTransfer_afterDueDate() (gas: 48543)
[PASS] test_userCannotTransfer_afterProceedsMarkedOffchain() (gas: 116276)
Suite result: ok. 9 passed; 0 failed; 0 skipped; finished in 1.38s (3.35ms CPU time)

Ran 31 tests for test/unit/ArtSenseV2Optimized/AdminSetters.t.sol:AdminSetters
[PASS] test_init_paymentToken_fromNetworkConfig() (gas: 11902)
[PASS] test_pause_onlyOwner() (gas: 16573)
[PASS] test_pause_unpause_updatesState() (gas: 28533)
[PASS] test_setAuctionProceeds_onlyOwner() (gas: 17639)
[PASS] test_setAuctionProceeds_updatesState() (gas: 42779)
[PASS] test_setAuctionProceeds_zero_reverts() (gas: 17377)
[PASS] test_setBaseContractURI_onlyOwner() (gas: 16526)
[PASS] test_setBaseContractURI_updatesAndEmits() (gas: 49722)
[PASS] test_setBaseTokenURIs_onlyOwner() (gas: 16920)
[PASS] test_setDueDate_inPast_reverts() (gas: 16912)
[PASS] test_setDueDate_onlyOwner() (gas: 17141)
[PASS] test_setDueDate_updatesState() (gas: 21617)
[PASS] test_setMaxPerWallet_onlyOwner() (gas: 17248)
[PASS] test_setMaxPerWallet_updatesState() (gas: 24528)
[PASS] test_setPaymentToken_decimalsNotSix_reverts() (gas: 135676)
[PASS] test_setPaymentToken_decimalsSix_updatesState() (gas: 1142865)
[PASS] test_setPaymentToken_onlyOwner() (gas: 1132802)
[PASS] test_setPaymentToken_zeroAddress_reverts() (gas: 17662)
[PASS] test_setRefundParams_feeTooHigh_reverts() (gas: 17112)
[PASS] test_setRefundParams_onlyOwner() (gas: 16898)
[PASS] test_setRefundParams_updatesState() (gas: 24040)
[PASS] test_setSaleEnabled_onlyOwner() (gas: 16602)
[PASS] test_setSaleEnabled_updatesState() (gas: 47338)
[PASS] test_setSalePrices_onlyOwner() (gas: 17441)
[PASS] test_setSalePrices_updatesState() (gas: 33534)
[PASS] test_setSaleQuantities_mismatch_reverts() (gas: 17597)
[PASS] test_setSaleQuantities_onlyOwner() (gas: 20188)
[PASS] test_setSaleQuantities_updatesState() (gas: 35510)
[PASS] test_setWalletLimitExcludedWallet_onlyOwner() (gas: 19685)
[PASS] test_setWalletLimitExcludedWallet_updatesMapping() (gas: 40685)
[PASS] test_unpause_onlyOwner() (gas: 29632)
Suite result: ok. 31 passed; 0 failed; 0 skipped; finished in 1.38s (17.14ms CPU time)

Ran 6 test suites in 1.39s (8.23s CPU time): 94 tests passed, 0 failed, 0 skipped (94 total tests)

| File                                   | % Lines           | % Statements      | % Branches      | % Funcs         |
|----------------------------------------|-------------------|-------------------|-----------------|-----------------|
| script/DeployArtSenseV1.s.sol          | 0.00% (0/22)      | 0.00% (0/20)      | 0.00% (0/2)     | 0.00% (0/2)     |
| script/DeployArtSenseV2.s.sol          | 0.00% (0/12)      | 0.00% (0/14)      | 100.00% (0/0)   | 0.00% (0/1)     |
| script/DeployArtSenseV2Optimized.s.sol | 100.00% (14/14)   | 100.00% (15/15)   | 100.00% (0/0)   | 100.00% (1/1)   |
| script/DeployUSDCMock.s.sol            | 0.00% (0/9)       | 0.00% (0/9)       | 0.00% (0/2)     | 0.00% (0/1)     |
| script/HelperConfig.s.sol              | 73.68% (28/38)    | 72.97% (27/37)    | 25.00% (2/8)    | 100.00% (7/7)   |
| script/Interactions/Admin.s.sol        | 0.00% (0/66)      | 0.00% (0/97)      | 0.00% (0/26)    | 0.00% (0/1)     |
| script/Interactions/Deposit.s.sol      | 0.00% (0/36)      | 0.00% (0/45)      | 0.00% (0/2)     | 0.00% (0/1)     |
| script/Interactions/OwnerMint.s.sol    | 0.00% (0/17)      | 0.00% (0/20)      | 100.00% (0/0)   | 0.00% (0/1)     |
| script/Interactions/PayProceeds.s.sol  | 0.00% (0/42)      | 0.00% (0/52)      | 0.00% (0/2)     | 0.00% (0/1)     |
| script/Interactions/PurchaseWeb2.s.sol | 0.00% (0/20)      | 0.00% (0/23)      | 100.00% (0/0)   | 0.00% (0/1)     |
| script/Interactions/RefundWeb2.s.sol   | 0.00% (0/21)      | 0.00% (0/23)      | 0.00% (0/2)     | 0.00% (0/1)     |
| script/Interactions/Status.s.sol       | 0.00% (0/118)     | 0.00% (0/124)     | 0.00% (0/23)    | 0.00% (0/5)     |
| script/Interactions/Withdraw.s.sol     | 0.00% (0/29)      | 0.00% (0/36)      | 100.00% (0/0)   | 0.00% (0/1)     |
| script/e2e/HappyPathPart1.s.sol        | 0.00% (0/124)     | 0.00% (0/138)     | 0.00% (0/26)    | 0.00% (0/3)     |
| script/e2e/HappyPathPart2.s.sol        | 0.00% (0/41)      | 0.00% (0/51)      | 0.00% (0/4)     | 0.00% (0/1)     |
| src/ArtSense.sol                       | 0.00% (0/106)     | 0.00% (0/115)     | 0.00% (0/31)    | 0.00% (0/19)    |
| src/ArtSenseV2.sol                     | 0.00% (0/257)     | 0.00% (0/331)     | 0.00% (0/61)    | 0.00% (0/34)    |
| src/ArtSenseV2Optimized.sol            | 90.09% (200/222)  | 86.79% (230/265)  | 74.47% (35/47)  | 89.74% (35/39)  |
| src/USDCMock.sol                       | 63.64% (7/11)     | 57.14% (4/7)      | 20.00% (1/5)    | 75.00% (3/4)    |
| Total                                  | 20.66% (249/1205) | 19.41% (276/1422) | 15.77% (38/241) | 37.10% (46/124) |
