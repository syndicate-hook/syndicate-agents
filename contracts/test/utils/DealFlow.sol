// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {SyndicateRouter} from "../../src/core/SyndicateRouter.sol";
import {SyndicateOrderBook} from "../../src/core/SyndicateOrderBook.sol";
import {ScriptDeployedBase} from "./ScriptDeployedBase.sol";

/// @notice Standard Syndicate scenarios on a script-deployed system, shared by the integration, fuzz and fork suites.
abstract contract DealFlow is ScriptDeployedBase {
    uint16 constant PUBLIC_CUT_BPS = 1_500; // manager's public fee: 15%
    uint16 constant MIN_SKIN_BPS = 2_000; // manager always holds ≥ 20%

    /// @dev Open params worth ≈ `usdcValue` mUSDC, half in each token, ≈ ±`halfWidth` ticks around the price.
    function _openParams(uint256 usdcValue, int24 halfWidth, uint16 minSkin, uint16 publicCut)
        internal
        view
        returns (SyndicateRouter.OpenParams memory p)
    {
        (p.amount0, p.amount1) = _amountsForValue(_value(usdcIs0 ? usdcValue : 0, usdcIs0 ? 0 : usdcValue));
        (p.tickLower, p.tickUpper) = _rangeAround(halfWidth);
        p.minSkinBps = minSkin;
        p.publicTerms = SyndicateRouter.PublicTerms({cutBps: publicCut, minJoinValue: 0});
    }

    /// @dev Bob (manager) opens a Syndicate with ≈ $200k of his own over ≈ ±10%.
    function _openStandardSyndicate() internal returns (uint256 id) {
        SyndicateRouter.OpenParams memory p = _openParams(200_000e6, 1_000, MIN_SKIN_BPS, PUBLIC_CUT_BPS);
        vm.prank(bob);
        id = router.openSyndicate(key, p);
    }

    /// @dev A passive LP joins the Syndicate on its public terms with mUSDC only.
    function _follow(address follower, uint256 id, uint128 usdcAmount) internal returns (uint128 shares) {
        (uint128 a0, uint128 a1) = _usdcAmounts(usdcAmount);
        vm.prank(follower);
        shares = router.join(
            id, SyndicateRouter.JoinParams({amount0: a0, amount1: a1, minShares: 0, maxCutBps: PUBLIC_CUT_BPS})
        );
    }

    /// @dev A passive LP posts an order: mUSDC escrow, their fee, the manager's minimum skin and amount.
    function _postOrder(address owner, uint128 usdcAmount, uint16 cut, uint16 minSkin, uint128 minManagerUsdc)
        internal
        returns (uint256 orderId)
    {
        uint128 minManagerValue = uint128(_value(usdcIs0 ? minManagerUsdc : 0, usdcIs0 ? 0 : minManagerUsdc));
        vm.prank(owner);
        orderId = orderBook.createOrder(
            key,
            usdcIs0,
            usdcAmount,
            SyndicateOrderBook.OrderTerms({
                cutBps: cut, minSkinBps: minSkin, minManagerValue: minManagerValue, minPoolLiquidity: 0
            })
        );
    }

    /// @dev Open, one follower joins with 25,000 mUSDC, then leaves: paid out while the Syndicate keeps running.
    function _runDeal() internal {
        uint256 id = _openStandardSyndicate();
        uint128 shares = _follow(alex, id, 25_000e6);

        SyndicateRouter.Syndicate memory s = router.getSyndicate(id);
        assertTrue(s.open);
        // Alex ≈ 25k of ≈ 225k → ~11% of the shares.
        assertApproxEqRel(uint256(shares) * 9, s.totalShares, 0.02e18);

        _nextBlock();
        vm.prank(alex);
        router.leave(id, shares);
        assertTrue(router.getSyndicate(id).open, "the manager's Syndicate keeps running");
        (uint256 c0, uint256 c1) = _claimable(alex);
        assertGt(c0 + c1, 0);
    }

    /// @dev Alex posts an order; Bob fills it with ≈ $200k: Alex is the first follower at his own fee.
    function _runOrderFill() internal returns (uint256 id) {
        uint256 orderId = _postOrder(alex, 25_000e6, 1_000, 3_000, 100_000e6);
        SyndicateRouter.OpenParams memory p = _openParams(200_000e6, 1_000, 3_000, PUBLIC_CUT_BPS);
        vm.prank(bob);
        id = orderBook.fillOrder(orderId, 0, p);

        assertEq(router.getSyndicate(id).leader, bob);
        assertEq(router.getFollower(id, alex).cutBps, 1_000, "Alex pays his own 10%");
        assertGt(router.getFollower(id, alex).shares, 0);
    }
}
