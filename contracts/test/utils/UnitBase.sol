// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {Deployers} from "@uniswap/v4-core/test/utils/Deployers.sol";
import {MockERC20} from "solmate/src/test/utils/mocks/MockERC20.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {ModifyLiquidityParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";

import {SyndicateHook} from "../../src/core/SyndicateHook.sol";
import {SyndicateRouter} from "../../src/core/SyndicateRouter.sol";
import {SyndicateOrderBook} from "../../src/core/SyndicateOrderBook.sol";

/**
 * @notice Isolated fixture for unit tests: a fresh PoolManager, the hook at a flag address (deployCodeTo, no
 * mining), the router and order book, and a 1:1 18/18-decimal pool with deep background liquidity.
 * Integration, fuzz and invariant suites use the real deploy script instead (ScriptDeployedBase).
 * @dev Cast: Bob is the manager (leader); Alex and Carol are passive LPs (followers).
 */
abstract contract UnitBase is Test, Deployers {
    using StateLibrary for *;

    SyndicateHook hook;
    SyndicateRouter router;
    SyndicateOrderBook orderBook;
    PoolKey poolKey;
    PoolId poolId;

    address bob = makeAddr("bob"); // manager
    address alex = makeAddr("alex"); // passive LP
    address carol = makeAddr("carol"); // passive LP

    uint16 constant MAX_DEVIATION_BPS = 100; // on sqrtPrice
    uint32 constant COOLDOWN = 1 hours;

    // Example terms only: every value is the manager's or the passive LP's own choice.
    uint16 constant PUBLIC_CUT_BPS = 1_500; // manager's public fee: 15%
    uint16 constant MIN_SKIN_BPS = 2_000; // manager always holds ≥ 20%

    function setUp() public virtual {
        deployFreshManagerAndRouters();
        deployMintAndApprove2Currencies();

        uint160 flags = uint160(
            Hooks.BEFORE_SWAP_FLAG | Hooks.BEFORE_ADD_LIQUIDITY_FLAG | Hooks.AFTER_ADD_LIQUIDITY_FLAG
                | Hooks.BEFORE_REMOVE_LIQUIDITY_FLAG | Hooks.AFTER_REMOVE_LIQUIDITY_FLAG
        );
        address hookAddr = address(flags ^ (0x4444 << 144));
        deployCodeTo(
            "SyndicateHook.sol:SyndicateHook", abi.encode(manager, address(this), MAX_DEVIATION_BPS, COOLDOWN), hookAddr
        );
        hook = SyndicateHook(hookAddr);
        router = new SyndicateRouter(manager, hook);
        orderBook = new SyndicateOrderBook(router, hook);
        hook.setRouter(address(router));
        router.setOrderBook(address(orderBook));

        (poolKey, poolId) = initPool(currency0, currency1, IHooks(hookAddr), 3000, SQRT_PRICE_1_1);

        // Deep background liquidity from other LPs (the manager's share of the range stays small, P3).
        modifyLiquidityRouter.modifyLiquidity(
            poolKey, ModifyLiquidityParams({tickLower: -6000, tickUpper: 6000, liquidityDelta: 10_000e18, salt: 0}), ""
        );

        for (uint256 i; i < 3; i++) {
            address user = [alex, bob, carol][i];
            MockERC20(Currency.unwrap(currency0)).mint(user, 1_000e18);
            MockERC20(Currency.unwrap(currency1)).mint(user, 1_000e18);
            vm.startPrank(user);
            MockERC20(Currency.unwrap(currency0)).approve(address(router), type(uint256).max);
            MockERC20(Currency.unwrap(currency1)).approve(address(router), type(uint256).max);
            MockERC20(Currency.unwrap(currency0)).approve(address(orderBook), type(uint256).max);
            MockERC20(Currency.unwrap(currency1)).approve(address(orderBook), type(uint256).max);
            vm.stopPrank();
        }

        // Tests start in a fresh block: the setup liquidity is part of the block-start state.
        _nextBlock();
    }

    // ---------------------------------------------------------------------------------------------
    // Helpers
    // ---------------------------------------------------------------------------------------------

    /// @dev Next block, 12s later. Uses cheatcode getters: via-IR may cache `block.number` within a function.
    function _nextBlock() internal {
        vm.roll(vm.getBlockNumber() + 1);
        vm.warp(vm.getBlockTimestamp() + 12);
    }

    /// @dev Bob's open params: 50 units of value (25 + 25) over [-600, 600].
    function _openParams(uint16 minSkin, uint16 publicCut, uint128 minJoin)
        internal
        pure
        returns (SyndicateRouter.OpenParams memory)
    {
        return SyndicateRouter.OpenParams({
            amount0: 25e18,
            amount1: 25e18,
            tickLower: -600,
            tickUpper: 600,
            minSkinBps: minSkin,
            minLiquidity: 0,
            publicTerms: SyndicateRouter.PublicTerms({cutBps: publicCut, minJoinValue: minJoin})
        });
    }

    function _openSyndicate() internal returns (uint256 id) {
        id = _openSyndicate(MIN_SKIN_BPS, PUBLIC_CUT_BPS);
    }

    function _openSyndicate(uint16 minSkin, uint16 publicCut) internal returns (uint256 id) {
        vm.prank(bob);
        id = router.openSyndicate(poolKey, _openParams(minSkin, publicCut, 0));
    }

    /// @dev Joins on the public terms, accepting any fee up to 100%.
    function _join(address user, uint256 id, uint128 amount0, uint128 amount1) internal returns (uint128 shares) {
        vm.prank(user);
        shares = router.join(
            id, SyndicateRouter.JoinParams({amount0: amount0, amount1: amount1, minShares: 0, maxCutBps: 10_000})
        );
    }

    /// @dev Bob's Syndicate (50 of value) with Alex following with 10 of value (token0 only) at the public fee.
    function _openWithFollower() internal returns (uint256 id) {
        id = _openSyndicate();
        _join(alex, id, 10e18, 0);
    }

    function _orderTerms(uint16 cut, uint16 minSkin, uint128 minManagerValue, uint128 floor)
        internal
        pure
        returns (SyndicateOrderBook.OrderTerms memory)
    {
        return SyndicateOrderBook.OrderTerms({
            cutBps: cut, minSkinBps: minSkin, minManagerValue: minManagerValue, minPoolLiquidity: floor
        });
    }

    function _generateFees() internal {
        for (uint256 i; i < 5; i++) {
            swap(poolKey, true, -2e18, "");
            swap(poolKey, false, -2e18, "");
        }
    }

    function _tick() internal view returns (int24 tick) {
        (, tick,,) = manager.getSlot0(poolId);
    }

    function _pushPriceOutOfRange() internal {
        swap(poolKey, false, -400e18, ""); // buy token0: price up, out of [-600, 600]
        _nextBlock(); // a later block: the attacker-free case
    }

    function _alignedRangeAroundPrice() internal view returns (int24 lower, int24 upper) {
        int24 t = _tick() / 60 * 60;
        return (t - 600, t + 600);
    }

    function _claimable(address user) internal view returns (uint256) {
        return router.getClaimable(user, currency0) + router.getClaimable(user, currency1);
    }

    /// @dev A follower's net fees and close payout not yet in their claimable balance.
    function _owed(uint256 id, address follower) internal view returns (uint256) {
        (uint256 o0, uint256 o1) = router.getFollowerOwed(id, follower);
        return o0 + o1;
    }

    function _claimAll(address user) internal returns (uint256 got0, uint256 got1) {
        vm.startPrank(user);
        got0 = router.claim(currency0);
        got1 = router.claim(currency1);
        vm.stopPrank();
    }

    /**
     * @dev Router solvency for one Syndicate: balances cover idle dust, claimables, and every follower's unsettled
     * gross fees (their net + the manager's pending cut) and close payout.
     */
    function _assertSolvent(uint256 id) internal view {
        SyndicateRouter.Syndicate memory s = router.getSyndicate(id);
        uint256 owed0 = s.idle0;
        uint256 owed1 = s.idle1;
        address[3] memory users = [alex, bob, carol];
        for (uint256 i; i < 3; i++) {
            owed0 += router.getClaimable(users[i], currency0);
            owed1 += router.getClaimable(users[i], currency1);
            (uint256 f0, uint256 f1) = router.getFollowerOwed(id, users[i]);
            (uint256 c0, uint256 c1) = router.getPendingLeaderCut(id, users[i]);
            owed0 += f0 + c0;
            owed1 += f1 + c1;
        }
        assertGe(currency0.balanceOf(address(router)), owed0, "router insolvent in token0");
        assertGe(currency1.balanceOf(address(router)), owed1, "router insolvent in token1");
    }
}
