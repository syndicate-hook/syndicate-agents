// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {PoolSwapTest} from "@uniswap/v4-core/src/test/PoolSwapTest.sol";

import {MockERC20} from "../../../script/mocks/MockERC20.sol";
import {SyndicateHook} from "../../../src/core/SyndicateHook.sol";
import {SyndicateRouter} from "../../../src/core/SyndicateRouter.sol";
import {SyndicateOrderBook} from "../../../src/core/SyndicateOrderBook.sol";
import {PriceMath} from "../../../src/libraries/PriceMath.sol";

/**
 * @notice Drives random but realistic activity on both sides of the market: managers open, top up, change public
 * terms, rebalance, withdraw and close; passive LPs join, leave (open or closed Syndicates), post/edit/cancel orders,
 * and managers fill them; anyone settles and collects fees; traders swap; time passes; everyone claims.
 * @dev Inputs are bounded to plausible values; calls that legitimately revert (a join above capacity or above the
 * joiner's fee limit, a fill that doesn't meet the order's terms, a price-capped action after a same-block swap)
 * are caught and counted, never treated as failures.
 */
contract SyndicateHandler is Test {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;

    uint256 constant BPS = 10_000;

    SyndicateRouter public router;
    SyndicateOrderBook public orderBook;
    SyndicateHook public hook;
    IPoolManager public manager;
    PoolSwapTest public swapRouter;
    PoolKey public key;
    PoolId public poolId;
    MockERC20 public weth;
    MockERC20 public usdc;
    bool public usdcIs0;

    address[] public leaders;
    address[] public followers;
    address public trader;

    uint256[] internal s_syndicateIds;
    uint256[] internal s_orderIds;

    /// @dev Ghost: a follower fully exited this Syndicate at some point (a later join is a new stake, new fee).
    mapping(uint256 syndicateId => mapping(address follower => bool)) public fullyExited;

    mapping(bytes32 => uint256) public calls; // successful calls per action
    mapping(bytes32 => uint256) public reverts; // caught reverts per action

    constructor(
        SyndicateRouter router_,
        SyndicateOrderBook orderBook_,
        SyndicateHook hook_,
        IPoolManager manager_,
        PoolSwapTest swapRouter_,
        PoolKey memory key_,
        MockERC20 weth_,
        MockERC20 usdc_,
        bool usdcIs0_
    ) {
        router = router_;
        orderBook = orderBook_;
        hook = hook_;
        manager = manager_;
        swapRouter = swapRouter_;
        key = key_;
        poolId = key_.toId();
        weth = weth_;
        usdc = usdc_;
        usdcIs0 = usdcIs0_;

        for (uint256 i; i < 2; i++) leaders.push(_actor(string.concat("leader", vm.toString(i))));
        for (uint256 i; i < 4; i++) followers.push(_actor(string.concat("follower", vm.toString(i))));
        trader = _actor("trader");
    }

    // ---------------------------------------------------------------------------------------------
    // Managers
    // ---------------------------------------------------------------------------------------------

    /// @dev A manager opens with $20k–$400k of his own, skin 5–80%, public fee 0–50%.
    function openSyndicate(uint256 leaderSeed, uint256 valueSeed, uint256 widthSeed, uint256 c, uint256 k) external {
        address leader = leaders[leaderSeed % leaders.length];
        SyndicateRouter.OpenParams memory p = _openParams(bound(valueSeed, 20_000e6, 400_000e6), widthSeed, k, c);
        vm.prank(leader);
        try router.openSyndicate(key, p) returns (uint256 id) {
            s_syndicateIds.push(id);
            calls["openSyndicate"]++;
        } catch {
            reverts["openSyndicate"]++;
        }
    }

    function setPublicTerms(uint256 idSeed, uint256 c, uint256 minJoinSeed) external {
        (bool found, uint256 id) = _openId(idSeed);
        if (!found) return;
        vm.prank(router.getSyndicate(id).leader);
        try router.setPublicTerms(
            id,
            SyndicateRouter.PublicTerms({cutBps: uint16(bound(c, 0, 5_000)), minJoinValue: uint128(bound(minJoinSeed, 0, 5_000e6))})
        ) {
            calls["setPublicTerms"]++;
        } catch {
            reverts["setPublicTerms"]++;
        }
    }

    function rebalance(uint256 idSeed, uint256 widthSeed) external {
        (bool found, uint256 id) = _openId(idSeed);
        if (!found) return;
        // A real manager waits out the cooldown and acts in a fresh block (same-block attempts: unit tests).
        vm.roll(vm.getBlockNumber() + 1);
        vm.warp(vm.getBlockTimestamp() + hook.getRebalanceCooldown());
        (int24 lower, int24 upper) = _rangeAround(widthSeed);
        vm.prank(router.getSyndicate(id).leader);
        try router.rebalance(id, lower, upper, 0) {
            calls["rebalance"]++;
        } catch {
            reverts["rebalance"]++;
        }
    }

    function leaderWithdraw(uint256 idSeed, uint256 fracSeed) external {
        (bool found, uint256 id) = _openId(idSeed);
        if (!found) return;
        SyndicateRouter.Syndicate memory s = router.getSyndicate(id);
        uint128 shares = uint128(uint256(s.leaderShares) * bound(fracSeed, 1, BPS) / BPS);
        if (shares == 0) return;
        vm.prank(s.leader);
        try router.leaderWithdraw(id, shares) {
            calls["leaderWithdraw"]++;
        } catch {
            reverts["leaderWithdraw"]++;
        }
    }

    function leaderClose(uint256 idSeed) external {
        (bool found, uint256 id) = _openId(idSeed);
        if (!found) return;
        vm.prank(router.getSyndicate(id).leader);
        try router.leaderClose(id) {
            calls["leaderClose"]++;
        } catch {
            reverts["leaderClose"]++;
        }
    }

    /// @dev A manager fills an open order with $20k–$400k, a skin 5–80%, public fee 0–50%.
    function fillOrder(uint256 orderSeed, uint256 leaderSeed, uint256 valueSeed, uint256 widthSeed, uint256 k)
        external
    {
        (bool found, uint256 orderId) = _openOrderId(orderSeed);
        if (!found) return;
        SyndicateOrderBook.Order memory o = orderBook.getOrder(orderId);
        SyndicateRouter.OpenParams memory p = _openParams(bound(valueSeed, 20_000e6, 400_000e6), widthSeed, k, 1_500);
        vm.prank(leaders[leaderSeed % leaders.length]);
        try orderBook.fillOrder(orderId, o.version, p) returns (uint256 id) {
            s_syndicateIds.push(id);
            calls["fillOrder"]++;
        } catch {
            reverts["fillOrder"]++;
        }
    }

    // ---------------------------------------------------------------------------------------------
    // Passive LPs (and manager top-ups)
    // ---------------------------------------------------------------------------------------------

    /// @dev A follower (or, 1 in 5, the manager topping up) joins with $500–$150k, in mUSDC, mWETH or both.
    function join(uint256 idSeed, uint256 userSeed, uint256 valueSeed, uint256 mixSeed, uint256 maxCutSeed) external {
        (bool found, uint256 id) = _openId(idSeed);
        if (!found) return;
        address user = userSeed % 5 == 0 ? router.getSyndicate(id).leader : followers[userSeed % followers.length];
        (uint128 a0, uint128 a1) = _joinAmounts(bound(valueSeed, 500e6, 150_000e6), mixSeed % 3);
        uint16 maxCut = uint16(bound(maxCutSeed, 0, BPS));

        vm.prank(user);
        try router.join(id, SyndicateRouter.JoinParams({amount0: a0, amount1: a1, minShares: 0, maxCutBps: maxCut})) {
            calls["join"]++;
        } catch {
            reverts["join"]++;
        }
    }

    /// @dev Picks a (Syndicate, follower) pair that actually holds shares, open or closed.
    function leave(uint256 idSeed, uint256 userSeed, uint256 fracSeed) external {
        uint256 n = s_syndicateIds.length;
        uint256 m = followers.length;
        for (uint256 i; i < n * m; i++) {
            uint256 id = s_syndicateIds[(idSeed % n + i / m) % n];
            address user = followers[(userSeed % m + i) % m];
            uint128 have = router.getFollower(id, user).shares;
            if (have == 0) continue;
            uint128 shares = uint128(uint256(have) * bound(fracSeed, 1, BPS) / BPS);
            if (shares == 0) shares = have;
            vm.prank(user);
            try router.leave(id, shares) {
                if (router.getFollower(id, user).shares == 0) fullyExited[id][user] = true;
                calls["leave"]++;
            } catch {
                reverts["leave"]++;
            }
            return;
        }
    }

    /// @dev A passive LP posts an order: $500–$60k escrow, fee 0–30%, manager skin 10–60%, manager ≥ $10k–$300k.
    function createOrder(uint256 userSeed, bool escrowUsdc, uint256 amountSeed, uint256 c, uint256 k, uint256 mSeed)
        external
    {
        address user = followers[userSeed % followers.length];
        uint128 amount = escrowUsdc
            ? uint128(bound(amountSeed, 500e6, 60_000e6))
            : uint128(bound(amountSeed, 0.2e18, 24e18));
        uint160 sqrtP = hook.peekSnapshot(poolId).sqrtPriceX96;
        uint256 minManagerUsdc = bound(mSeed, 10_000e6, 300_000e6);
        uint128 minManagerValue = uint128(
            usdcIs0 ? PriceMath.valueInToken1(minManagerUsdc, 0, sqrtP) : PriceMath.valueInToken1(0, minManagerUsdc, sqrtP)
        );
        SyndicateOrderBook.OrderTerms memory terms = SyndicateOrderBook.OrderTerms({
            cutBps: uint16(bound(c, 0, 3_000)),
            minSkinBps: uint16(bound(k, 1_000, 6_000)),
            minManagerValue: minManagerValue,
            minPoolLiquidity: 0
        });
        bool deposit0 = escrowUsdc ? usdcIs0 : !usdcIs0;
        vm.prank(user);
        try orderBook.createOrder(key, deposit0, amount, terms) returns (uint256 orderId) {
            s_orderIds.push(orderId);
            calls["createOrder"]++;
        } catch {
            reverts["createOrder"]++;
        }
    }

    function editOrder(uint256 orderSeed, uint256 c, uint256 k) external {
        (bool found, uint256 orderId) = _openOrderId(orderSeed);
        if (!found) return;
        SyndicateOrderBook.Order memory o = orderBook.getOrder(orderId);
        SyndicateOrderBook.OrderTerms memory terms = o.terms;
        terms.cutBps = uint16(bound(c, 0, 3_000));
        terms.minSkinBps = uint16(bound(k, 1_000, 6_000));
        vm.prank(o.owner);
        try orderBook.editOrder(orderId, terms) {
            calls["editOrder"]++;
        } catch {
            reverts["editOrder"]++;
        }
    }

    function cancelOrder(uint256 orderSeed) external {
        (bool found, uint256 orderId) = _openOrderId(orderSeed);
        if (!found) return;
        vm.prank(orderBook.getOrder(orderId).owner);
        try orderBook.cancelOrder(orderId) {
            calls["cancelOrder"]++;
        } catch {
            reverts["cancelOrder"]++;
        }
    }

    // ---------------------------------------------------------------------------------------------
    // Anyone
    // ---------------------------------------------------------------------------------------------

    function collectFees(uint256 idSeed) external {
        (bool found, uint256 id) = _openId(idSeed);
        if (!found) return;
        try router.collectFees(id) {
            calls["collectFees"]++;
        } catch {
            reverts["collectFees"]++;
        }
    }

    function settleFor(uint256 idSeed, uint256 userSeed) external {
        uint256 n = s_syndicateIds.length;
        if (n == 0) return;
        router.settleFor(s_syndicateIds[idSeed % n], followers[userSeed % followers.length]);
        calls["settleFor"]++;
    }

    /// @dev Settles every follower of one Syndicate in one call (the manager collecting all his fees).
    function settleMany(uint256 idSeed) external {
        uint256 n = s_syndicateIds.length;
        if (n == 0) return;
        router.settleMany(s_syndicateIds[idSeed % n], followers);
        calls["settleMany"]++;
    }

    /// @dev Claims both tokens, alternating between two `claim` calls and one `claimMany`.
    function claim(uint256 userSeed) external {
        vm.startPrank(userAt(userSeed % userCount()));
        if (userSeed % 2 == 0) {
            router.claim(key.currency0);
            router.claim(key.currency1);
        } else {
            Currency[] memory currencies = new Currency[](2);
            (currencies[0], currencies[1]) = (key.currency0, key.currency1);
            router.claimMany(currencies);
        }
        vm.stopPrank();
        calls["claim"]++;
    }

    /// @dev Trader swaps up to ~$60k either way, generating fees and moving the price.
    function swap(bool sellUsdc, uint256 sizeSeed) external {
        uint256 amountIn = sellUsdc ? bound(sizeSeed, 100e6, 60_000e6) : bound(sizeSeed, 0.04e18, 24e18);
        bool zeroForOne = sellUsdc ? usdcIs0 : !usdcIs0;
        vm.prank(trader);
        try swapRouter.swap(
            key,
            SwapParams({
                zeroForOne: zeroForOne,
                amountSpecified: -int256(amountIn),
                sqrtPriceLimitX96: zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
            }),
            PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}),
            ""
        ) {
            calls["swap"]++;
        } catch {
            reverts["swap"]++;
        }
    }

    /// @dev Moves to a later block, 1 second to 1 hour later (lets cooldowns expire and snapshots refresh).
    function nextBlock(uint256 secondsSeed) external {
        vm.roll(vm.getBlockNumber() + 1);
        vm.warp(vm.getBlockTimestamp() + bound(secondsSeed, 1, 1 hours));
        calls["nextBlock"]++;
    }

    // ---------------------------------------------------------------------------------------------
    // Views for invariants
    // ---------------------------------------------------------------------------------------------

    function syndicateCount() external view returns (uint256) {
        return s_syndicateIds.length;
    }

    function syndicateIdAt(uint256 i) external view returns (uint256) {
        return s_syndicateIds[i];
    }

    function orderCount() external view returns (uint256) {
        return s_orderIds.length;
    }

    function orderIdAt(uint256 i) external view returns (uint256) {
        return s_orderIds[i];
    }

    function followerCount() external view returns (uint256) {
        return followers.length;
    }

    function userCount() public view returns (uint256) {
        return leaders.length + followers.length;
    }

    function userAt(uint256 i) public view returns (address) {
        return i < leaders.length ? leaders[i] : followers[i - leaders.length];
    }

    // ---------------------------------------------------------------------------------------------
    // Internals
    // ---------------------------------------------------------------------------------------------

    function _actor(string memory name) internal returns (address user) {
        user = makeAddr(name);
        weth.mint(user, 1_000_000e18);
        usdc.mint(user, 2_500_000_000e6);
        vm.startPrank(user);
        weth.approve(address(router), type(uint256).max);
        usdc.approve(address(router), type(uint256).max);
        weth.approve(address(orderBook), type(uint256).max);
        usdc.approve(address(orderBook), type(uint256).max);
        weth.approve(address(swapRouter), type(uint256).max);
        usdc.approve(address(swapRouter), type(uint256).max);
        vm.stopPrank();
    }

    function _openParams(uint256 usdcValue, uint256 widthSeed, uint256 skinSeed, uint256 cutSeed)
        internal
        view
        returns (SyndicateRouter.OpenParams memory p)
    {
        (p.amount0, p.amount1) = _amountsForUsdcValue(usdcValue);
        (p.tickLower, p.tickUpper) = _rangeAround(widthSeed);
        p.minSkinBps = uint16(bound(skinSeed, 500, 8_000));
        p.publicTerms = SyndicateRouter.PublicTerms({cutBps: uint16(bound(cutSeed, 0, 5_000)), minJoinValue: 0});
    }

    /// @dev Half/half amounts worth `usdcValue` mUSDC at the block-start price.
    function _amountsForUsdcValue(uint256 usdcValue) internal view returns (uint128 a0, uint128 a1) {
        uint160 sqrtP = hook.peekSnapshot(poolId).sqrtPriceX96;
        uint256 half = usdcValue / 2;
        uint256 wethHalf = usdcIs0 ? PriceMath.token0InToken1(half, sqrtP) : PriceMath.token1InToken0(half, sqrtP);
        (a0, a1) = usdcIs0 ? (uint128(half), uint128(wethHalf)) : (uint128(wethHalf), uint128(half));
    }

    /// @dev mix 0: mUSDC only, 1: mWETH only, 2: both.
    function _joinAmounts(uint256 usdcValue, uint256 mix) internal view returns (uint128 a0, uint128 a1) {
        if (mix == 2) return _amountsForUsdcValue(usdcValue);
        (uint128 h0, uint128 h1) = _amountsForUsdcValue(usdcValue * 2);
        bool usdcOnly = mix == 0;
        if (usdcIs0) return usdcOnly ? (h0, uint128(0)) : (uint128(0), h1);
        return usdcOnly ? (uint128(0), h1) : (h0, uint128(0));
    }

    /// @dev A range of 120–3,000 ticks either side of the current price, aligned to the tick spacing.
    function _rangeAround(uint256 widthSeed) internal view returns (int24 lower, int24 upper) {
        int24 spacing = key.tickSpacing;
        int24 half = int24(int256(bound(widthSeed, 2, 50))) * spacing;
        (, int24 t,,) = manager.getSlot0(poolId);
        int24 base = t / spacing * spacing;
        if (t < 0 && t % spacing != 0) base -= spacing;
        lower = base - half;
        upper = base + spacing + half;
    }

    /// @dev Seeds are reduced modulo the length first: `seed + i` would overflow for seeds near 2^256.
    function _openId(uint256 seed) internal view returns (bool, uint256) {
        uint256 n = s_syndicateIds.length;
        for (uint256 i; i < n; i++) {
            uint256 id = s_syndicateIds[(seed % n + i) % n];
            if (router.getSyndicate(id).open) return (true, id);
        }
        return (false, 0);
    }

    function _openOrderId(uint256 seed) internal view returns (bool, uint256) {
        uint256 n = s_orderIds.length;
        for (uint256 i; i < n; i++) {
            uint256 id = s_orderIds[(seed % n + i) % n];
            if (orderBook.getOrder(id).status == SyndicateOrderBook.OrderStatus.OPEN) return (true, id);
        }
        return (false, 0);
    }
}
