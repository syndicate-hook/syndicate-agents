//////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// PoolSwapTest
//////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export const poolSwapTestAbi = [
  {
    type: 'constructor',
    inputs: [
      {
        name: '_manager',
        internalType: 'contract IPoolManager',
        type: 'address',
      },
    ],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [],
    name: 'manager',
    outputs: [
      { name: '', internalType: 'contract IPoolManager', type: 'address' },
    ],
    stateMutability: 'view',
  },
  {
    type: 'function',
    inputs: [
      {
        name: 'key',
        internalType: 'struct PoolKey',
        type: 'tuple',
        components: [
          { name: 'currency0', internalType: 'Currency', type: 'address' },
          { name: 'currency1', internalType: 'Currency', type: 'address' },
          { name: 'fee', internalType: 'uint24', type: 'uint24' },
          { name: 'tickSpacing', internalType: 'int24', type: 'int24' },
          { name: 'hooks', internalType: 'contract IHooks', type: 'address' },
        ],
      },
      {
        name: 'params',
        internalType: 'struct SwapParams',
        type: 'tuple',
        components: [
          { name: 'zeroForOne', internalType: 'bool', type: 'bool' },
          { name: 'amountSpecified', internalType: 'int256', type: 'int256' },
          {
            name: 'sqrtPriceLimitX96',
            internalType: 'uint160',
            type: 'uint160',
          },
        ],
      },
      {
        name: 'testSettings',
        internalType: 'struct PoolSwapTest.TestSettings',
        type: 'tuple',
        components: [
          { name: 'takeClaims', internalType: 'bool', type: 'bool' },
          { name: 'settleUsingBurn', internalType: 'bool', type: 'bool' },
        ],
      },
      { name: 'hookData', internalType: 'bytes', type: 'bytes' },
    ],
    name: 'swap',
    outputs: [{ name: 'delta', internalType: 'BalanceDelta', type: 'int256' }],
    stateMutability: 'payable',
  },
  {
    type: 'function',
    inputs: [{ name: 'rawData', internalType: 'bytes', type: 'bytes' }],
    name: 'unlockCallback',
    outputs: [{ name: '', internalType: 'bytes', type: 'bytes' }],
    stateMutability: 'nonpayable',
  },
  { type: 'error', inputs: [], name: 'NoSwapOccurred' },
] as const

//////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// SyndicateAgentFactory
//////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export const syndicateAgentFactoryAbi = [
  {
    type: 'constructor',
    inputs: [
      {
        name: 'router',
        internalType: 'contract SyndicateRouter',
        type: 'address',
      },
      {
        name: 'orderBook',
        internalType: 'contract SyndicateOrderBook',
        type: 'address',
      },
    ],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [
      { name: 'agent', internalType: 'address', type: 'address' },
      {
        name: 'limits',
        internalType: 'struct SyndicateAgentMandate.Limits',
        type: 'tuple',
        components: [
          { name: 'canRebalance', internalType: 'bool', type: 'bool' },
          { name: 'canFillOrders', internalType: 'bool', type: 'bool' },
          { name: 'minWidthTicks', internalType: 'int24', type: 'int24' },
          { name: 'maxWidthTicks', internalType: 'int24', type: 'int24' },
          {
            name: 'minRebalanceInterval',
            internalType: 'uint32',
            type: 'uint32',
          },
          { name: 'maxRebalancesPerDay', internalType: 'uint8', type: 'uint8' },
          { name: 'maxOpenSyndicates', internalType: 'uint8', type: 'uint8' },
          { name: 'minOrderCutBps', internalType: 'uint16', type: 'uint16' },
          { name: 'skinBps', internalType: 'uint16', type: 'uint16' },
          {
            name: 'maxCapitalPerFill',
            internalType: 'uint128',
            type: 'uint128',
          },
          {
            name: 'publicTerms',
            internalType: 'struct SyndicateRouter.PublicTerms',
            type: 'tuple',
            components: [
              { name: 'cutBps', internalType: 'uint16', type: 'uint16' },
              {
                name: 'minJoinValue',
                internalType: 'uint128',
                type: 'uint128',
              },
            ],
          },
        ],
      },
      {
        name: 'allowedPools',
        internalType: 'struct PoolKey[]',
        type: 'tuple[]',
        components: [
          { name: 'currency0', internalType: 'Currency', type: 'address' },
          { name: 'currency1', internalType: 'Currency', type: 'address' },
          { name: 'fee', internalType: 'uint24', type: 'uint24' },
          { name: 'tickSpacing', internalType: 'int24', type: 'int24' },
          { name: 'hooks', internalType: 'contract IHooks', type: 'address' },
        ],
      },
    ],
    name: 'createMandate',
    outputs: [
      {
        name: 'mandate',
        internalType: 'contract SyndicateAgentMandate',
        type: 'address',
      },
    ],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [],
    name: 'getMandateCount',
    outputs: [{ name: '', internalType: 'uint256', type: 'uint256' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    inputs: [],
    name: 'getMandates',
    outputs: [{ name: '', internalType: 'address[]', type: 'address[]' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    inputs: [{ name: 'owner', internalType: 'address', type: 'address' }],
    name: 'getMandatesOf',
    outputs: [{ name: '', internalType: 'address[]', type: 'address[]' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    inputs: [],
    name: 'getOrderBook',
    outputs: [
      {
        name: '',
        internalType: 'contract SyndicateOrderBook',
        type: 'address',
      },
    ],
    stateMutability: 'view',
  },
  {
    type: 'function',
    inputs: [],
    name: 'getRouter',
    outputs: [
      { name: '', internalType: 'contract SyndicateRouter', type: 'address' },
    ],
    stateMutability: 'view',
  },
  {
    type: 'function',
    inputs: [{ name: 'account', internalType: 'address', type: 'address' }],
    name: 'isMandate',
    outputs: [{ name: '', internalType: 'bool', type: 'bool' }],
    stateMutability: 'view',
  },
  {
    type: 'event',
    anonymous: false,
    inputs: [
      {
        name: 'mandate',
        internalType: 'address',
        type: 'address',
        indexed: true,
      },
      {
        name: 'owner',
        internalType: 'address',
        type: 'address',
        indexed: true,
      },
      {
        name: 'agent',
        internalType: 'address',
        type: 'address',
        indexed: true,
      },
      {
        name: 'limits',
        internalType: 'struct SyndicateAgentMandate.Limits',
        type: 'tuple',
        components: [
          { name: 'canRebalance', internalType: 'bool', type: 'bool' },
          { name: 'canFillOrders', internalType: 'bool', type: 'bool' },
          { name: 'minWidthTicks', internalType: 'int24', type: 'int24' },
          { name: 'maxWidthTicks', internalType: 'int24', type: 'int24' },
          {
            name: 'minRebalanceInterval',
            internalType: 'uint32',
            type: 'uint32',
          },
          { name: 'maxRebalancesPerDay', internalType: 'uint8', type: 'uint8' },
          { name: 'maxOpenSyndicates', internalType: 'uint8', type: 'uint8' },
          { name: 'minOrderCutBps', internalType: 'uint16', type: 'uint16' },
          { name: 'skinBps', internalType: 'uint16', type: 'uint16' },
          {
            name: 'maxCapitalPerFill',
            internalType: 'uint128',
            type: 'uint128',
          },
          {
            name: 'publicTerms',
            internalType: 'struct SyndicateRouter.PublicTerms',
            type: 'tuple',
            components: [
              { name: 'cutBps', internalType: 'uint16', type: 'uint16' },
              {
                name: 'minJoinValue',
                internalType: 'uint128',
                type: 'uint128',
              },
            ],
          },
        ],
        indexed: false,
      },
    ],
    name: 'MandateCreated',
  },
] as const

//////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// SyndicateAgentMandate
//////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export const syndicateAgentMandateAbi = [
  {
    type: 'constructor',
    inputs: [
      {
        name: 'router',
        internalType: 'contract SyndicateRouter',
        type: 'address',
      },
      {
        name: 'orderBook',
        internalType: 'contract SyndicateOrderBook',
        type: 'address',
      },
      { name: 'owner', internalType: 'address', type: 'address' },
      { name: 'agent', internalType: 'address', type: 'address' },
      {
        name: 'limits',
        internalType: 'struct SyndicateAgentMandate.Limits',
        type: 'tuple',
        components: [
          { name: 'canRebalance', internalType: 'bool', type: 'bool' },
          { name: 'canFillOrders', internalType: 'bool', type: 'bool' },
          { name: 'minWidthTicks', internalType: 'int24', type: 'int24' },
          { name: 'maxWidthTicks', internalType: 'int24', type: 'int24' },
          {
            name: 'minRebalanceInterval',
            internalType: 'uint32',
            type: 'uint32',
          },
          { name: 'maxRebalancesPerDay', internalType: 'uint8', type: 'uint8' },
          { name: 'maxOpenSyndicates', internalType: 'uint8', type: 'uint8' },
          { name: 'minOrderCutBps', internalType: 'uint16', type: 'uint16' },
          { name: 'skinBps', internalType: 'uint16', type: 'uint16' },
          {
            name: 'maxCapitalPerFill',
            internalType: 'uint128',
            type: 'uint128',
          },
          {
            name: 'publicTerms',
            internalType: 'struct SyndicateRouter.PublicTerms',
            type: 'tuple',
            components: [
              { name: 'cutBps', internalType: 'uint16', type: 'uint16' },
              {
                name: 'minJoinValue',
                internalType: 'uint128',
                type: 'uint128',
              },
            ],
          },
        ],
      },
      {
        name: 'allowedPools',
        internalType: 'struct PoolKey[]',
        type: 'tuple[]',
        components: [
          { name: 'currency0', internalType: 'Currency', type: 'address' },
          { name: 'currency1', internalType: 'Currency', type: 'address' },
          { name: 'fee', internalType: 'uint24', type: 'uint24' },
          { name: 'tickSpacing', internalType: 'int24', type: 'int24' },
          { name: 'hooks', internalType: 'contract IHooks', type: 'address' },
        ],
      },
    ],
    stateMutability: 'nonpayable',
  },
  { type: 'receive', stateMutability: 'payable' },
  {
    type: 'function',
    inputs: [
      { name: 'currencies', internalType: 'Currency[]', type: 'address[]' },
      { name: 'note', internalType: 'string', type: 'string' },
    ],
    name: 'claim',
    outputs: [],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [
      { name: 'syndicateId', internalType: 'uint256', type: 'uint256' },
      { name: 'note', internalType: 'string', type: 'string' },
    ],
    name: 'collectFees',
    outputs: [],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [
      { name: 'orderId', internalType: 'uint256', type: 'uint256' },
      { name: 'expectedVersion', internalType: 'uint32', type: 'uint32' },
      { name: 'amount0', internalType: 'uint128', type: 'uint128' },
      { name: 'amount1', internalType: 'uint128', type: 'uint128' },
      { name: 'tickLower', internalType: 'int24', type: 'int24' },
      { name: 'tickUpper', internalType: 'int24', type: 'int24' },
      { name: 'minLiquidity', internalType: 'uint128', type: 'uint128' },
      { name: 'note', internalType: 'string', type: 'string' },
    ],
    name: 'fillOrder',
    outputs: [
      { name: 'syndicateId', internalType: 'uint256', type: 'uint256' },
    ],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [],
    name: 'getAgent',
    outputs: [{ name: '', internalType: 'address', type: 'address' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    inputs: [],
    name: 'getAllowedPools',
    outputs: [{ name: '', internalType: 'PoolId[]', type: 'bytes32[]' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    inputs: [],
    name: 'getFactory',
    outputs: [{ name: '', internalType: 'address', type: 'address' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    inputs: [],
    name: 'getGasBudget',
    outputs: [{ name: '', internalType: 'uint256', type: 'uint256' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    inputs: [{ name: 'syndicateId', internalType: 'uint256', type: 'uint256' }],
    name: 'getLastAgentRebalanceAt',
    outputs: [{ name: '', internalType: 'uint256', type: 'uint256' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    inputs: [],
    name: 'getLimits',
    outputs: [
      {
        name: '',
        internalType: 'struct SyndicateAgentMandate.Limits',
        type: 'tuple',
        components: [
          { name: 'canRebalance', internalType: 'bool', type: 'bool' },
          { name: 'canFillOrders', internalType: 'bool', type: 'bool' },
          { name: 'minWidthTicks', internalType: 'int24', type: 'int24' },
          { name: 'maxWidthTicks', internalType: 'int24', type: 'int24' },
          {
            name: 'minRebalanceInterval',
            internalType: 'uint32',
            type: 'uint32',
          },
          { name: 'maxRebalancesPerDay', internalType: 'uint8', type: 'uint8' },
          { name: 'maxOpenSyndicates', internalType: 'uint8', type: 'uint8' },
          { name: 'minOrderCutBps', internalType: 'uint16', type: 'uint16' },
          { name: 'skinBps', internalType: 'uint16', type: 'uint16' },
          {
            name: 'maxCapitalPerFill',
            internalType: 'uint128',
            type: 'uint128',
          },
          {
            name: 'publicTerms',
            internalType: 'struct SyndicateRouter.PublicTerms',
            type: 'tuple',
            components: [
              { name: 'cutBps', internalType: 'uint16', type: 'uint16' },
              {
                name: 'minJoinValue',
                internalType: 'uint128',
                type: 'uint128',
              },
            ],
          },
        ],
      },
    ],
    stateMutability: 'view',
  },
  {
    type: 'function',
    inputs: [],
    name: 'getOpenSyndicateCount',
    outputs: [{ name: '', internalType: 'uint8', type: 'uint8' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    inputs: [],
    name: 'getOrderBook',
    outputs: [
      {
        name: '',
        internalType: 'contract SyndicateOrderBook',
        type: 'address',
      },
    ],
    stateMutability: 'view',
  },
  {
    type: 'function',
    inputs: [],
    name: 'getOwner',
    outputs: [{ name: '', internalType: 'address', type: 'address' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    inputs: [],
    name: 'getRebalancesToday',
    outputs: [
      { name: 'used', internalType: 'uint8', type: 'uint8' },
      { name: 'cap', internalType: 'uint8', type: 'uint8' },
    ],
    stateMutability: 'view',
  },
  {
    type: 'function',
    inputs: [],
    name: 'getRouter',
    outputs: [
      { name: '', internalType: 'contract SyndicateRouter', type: 'address' },
    ],
    stateMutability: 'view',
  },
  {
    type: 'function',
    inputs: [],
    name: 'getSyndicateIds',
    outputs: [{ name: '', internalType: 'uint256[]', type: 'uint256[]' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    inputs: [],
    name: 'isPaused',
    outputs: [{ name: '', internalType: 'bool', type: 'bool' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    inputs: [{ name: 'poolId', internalType: 'PoolId', type: 'bytes32' }],
    name: 'isPoolAllowed',
    outputs: [{ name: '', internalType: 'bool', type: 'bool' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    inputs: [{ name: 'syndicateId', internalType: 'uint256', type: 'uint256' }],
    name: 'leaderClose',
    outputs: [],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [
      { name: 'syndicateId', internalType: 'uint256', type: 'uint256' },
      { name: 'shares', internalType: 'uint128', type: 'uint128' },
    ],
    name: 'leaderWithdraw',
    outputs: [],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [
      {
        name: 'key',
        internalType: 'struct PoolKey',
        type: 'tuple',
        components: [
          { name: 'currency0', internalType: 'Currency', type: 'address' },
          { name: 'currency1', internalType: 'Currency', type: 'address' },
          { name: 'fee', internalType: 'uint24', type: 'uint24' },
          { name: 'tickSpacing', internalType: 'int24', type: 'int24' },
          { name: 'hooks', internalType: 'contract IHooks', type: 'address' },
        ],
      },
      { name: 'amount0', internalType: 'uint128', type: 'uint128' },
      { name: 'amount1', internalType: 'uint128', type: 'uint128' },
      { name: 'tickLower', internalType: 'int24', type: 'int24' },
      { name: 'tickUpper', internalType: 'int24', type: 'int24' },
      { name: 'minLiquidity', internalType: 'uint128', type: 'uint128' },
      {
        name: 'publicTerms',
        internalType: 'struct SyndicateRouter.PublicTerms',
        type: 'tuple',
        components: [
          { name: 'cutBps', internalType: 'uint16', type: 'uint16' },
          { name: 'minJoinValue', internalType: 'uint128', type: 'uint128' },
        ],
      },
    ],
    name: 'openSyndicate',
    outputs: [
      { name: 'syndicateId', internalType: 'uint256', type: 'uint256' },
    ],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [
      { name: 'syndicateId', internalType: 'uint256', type: 'uint256' },
      { name: 'tickLower', internalType: 'int24', type: 'int24' },
      { name: 'tickUpper', internalType: 'int24', type: 'int24' },
      { name: 'minLiquidity', internalType: 'uint128', type: 'uint128' },
      { name: 'note', internalType: 'string', type: 'string' },
    ],
    name: 'rebalance',
    outputs: [],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [{ name: 'agent', internalType: 'address', type: 'address' }],
    name: 'setAgent',
    outputs: [],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [{ name: 'paused', internalType: 'bool', type: 'bool' }],
    name: 'setPaused',
    outputs: [],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [
      { name: 'syndicateId', internalType: 'uint256', type: 'uint256' },
      {
        name: 'publicTerms',
        internalType: 'struct SyndicateRouter.PublicTerms',
        type: 'tuple',
        components: [
          { name: 'cutBps', internalType: 'uint16', type: 'uint16' },
          { name: 'minJoinValue', internalType: 'uint128', type: 'uint128' },
        ],
      },
    ],
    name: 'setPublicTerms',
    outputs: [],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [
      { name: 'syndicateId', internalType: 'uint256', type: 'uint256' },
      { name: 'followers', internalType: 'address[]', type: 'address[]' },
      { name: 'note', internalType: 'string', type: 'string' },
    ],
    name: 'settleMany',
    outputs: [],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [
      { name: 'currency', internalType: 'Currency', type: 'address' },
      { name: 'amount', internalType: 'uint256', type: 'uint256' },
    ],
    name: 'withdraw',
    outputs: [],
    stateMutability: 'nonpayable',
  },
  {
    type: 'event',
    anonymous: false,
    inputs: [
      {
        name: 'agent',
        internalType: 'address',
        type: 'address',
        indexed: true,
      },
    ],
    name: 'AgentSet',
  },
  {
    type: 'event',
    anonymous: false,
    inputs: [
      { name: 'from', internalType: 'address', type: 'address', indexed: true },
      {
        name: 'amount',
        internalType: 'uint256',
        type: 'uint256',
        indexed: false,
      },
    ],
    name: 'GasDeposited',
  },
  {
    type: 'event',
    anonymous: false,
    inputs: [
      {
        name: 'agent',
        internalType: 'address',
        type: 'address',
        indexed: true,
      },
      {
        name: 'amount',
        internalType: 'uint256',
        type: 'uint256',
        indexed: false,
      },
    ],
    name: 'GasRefunded',
  },
  {
    type: 'event',
    anonymous: false,
    inputs: [
      {
        name: 'syndicateId',
        internalType: 'uint256',
        type: 'uint256',
        indexed: true,
      },
      {
        name: 'action',
        internalType: 'enum SyndicateAgentMandate.Action',
        type: 'uint8',
        indexed: true,
      },
      {
        name: 'caller',
        internalType: 'address',
        type: 'address',
        indexed: true,
      },
      { name: 'note', internalType: 'string', type: 'string', indexed: false },
    ],
    name: 'MandateAction',
  },
  {
    type: 'event',
    anonymous: false,
    inputs: [
      { name: 'paused', internalType: 'bool', type: 'bool', indexed: false },
    ],
    name: 'PausedSet',
  },
  {
    type: 'event',
    anonymous: false,
    inputs: [
      {
        name: 'currency',
        internalType: 'Currency',
        type: 'address',
        indexed: true,
      },
      {
        name: 'amount',
        internalType: 'uint256',
        type: 'uint256',
        indexed: false,
      },
    ],
    name: 'Withdrawn',
  },
  { type: 'error', inputs: [], name: 'ReentrancyGuardReentrantCall' },
  {
    type: 'error',
    inputs: [{ name: 'token', internalType: 'address', type: 'address' }],
    name: 'SafeERC20FailedOperation',
  },
  {
    type: 'error',
    inputs: [
      { name: 'value', internalType: 'uint256', type: 'uint256' },
      { name: 'maxValue', internalType: 'uint256', type: 'uint256' },
    ],
    name: 'SyndicateAgentMandate__CapitalAboveLimit',
  },
  {
    type: 'error',
    inputs: [{ name: 'cap', internalType: 'uint8', type: 'uint8' }],
    name: 'SyndicateAgentMandate__DailyRebalanceCapReached',
  },
  { type: 'error', inputs: [], name: 'SyndicateAgentMandate__FillNotAllowed' },
  { type: 'error', inputs: [], name: 'SyndicateAgentMandate__InvalidParams' },
  {
    type: 'error',
    inputs: [],
    name: 'SyndicateAgentMandate__NativeTransferFailed',
  },
  { type: 'error', inputs: [], name: 'SyndicateAgentMandate__NotOperator' },
  { type: 'error', inputs: [], name: 'SyndicateAgentMandate__NotOwner' },
  {
    type: 'error',
    inputs: [{ name: 'length', internalType: 'uint256', type: 'uint256' }],
    name: 'SyndicateAgentMandate__NoteTooLong',
  },
  {
    type: 'error',
    inputs: [
      { name: 'cutBps', internalType: 'uint16', type: 'uint16' },
      { name: 'minCutBps', internalType: 'uint16', type: 'uint16' },
    ],
    name: 'SyndicateAgentMandate__OrderCutTooLow',
  },
  {
    type: 'error',
    inputs: [
      { name: 'orderSkinBps', internalType: 'uint16', type: 'uint16' },
      { name: 'skinBps', internalType: 'uint16', type: 'uint16' },
    ],
    name: 'SyndicateAgentMandate__OrderSkinTooHigh',
  },
  { type: 'error', inputs: [], name: 'SyndicateAgentMandate__Paused' },
  {
    type: 'error',
    inputs: [{ name: 'poolId', internalType: 'PoolId', type: 'bytes32' }],
    name: 'SyndicateAgentMandate__PoolNotAllowed',
  },
  {
    type: 'error',
    inputs: [
      { name: 'width', internalType: 'int24', type: 'int24' },
      { name: 'minWidth', internalType: 'int24', type: 'int24' },
      { name: 'maxWidth', internalType: 'int24', type: 'int24' },
    ],
    name: 'SyndicateAgentMandate__RangeWidthOutOfBounds',
  },
  {
    type: 'error',
    inputs: [],
    name: 'SyndicateAgentMandate__RebalanceNotAllowed',
  },
  {
    type: 'error',
    inputs: [{ name: 'readyAt', internalType: 'uint256', type: 'uint256' }],
    name: 'SyndicateAgentMandate__RebalanceTooSoon',
  },
  {
    type: 'error',
    inputs: [{ name: 'max', internalType: 'uint8', type: 'uint8' }],
    name: 'SyndicateAgentMandate__TooManyOpenSyndicates',
  },
  {
    type: 'error',
    inputs: [],
    name: 'SyndicateAgentMandate__ZeroSlippageLimit',
  },
] as const

//////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// SyndicateHook
//////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export const syndicateHookAbi = [
  {
    type: 'constructor',
    inputs: [
      {
        name: 'poolManager_',
        internalType: 'contract IPoolManager',
        type: 'address',
      },
      { name: 'deployer', internalType: 'address', type: 'address' },
      {
        name: 'maxSqrtPriceDeviationBps',
        internalType: 'uint16',
        type: 'uint16',
      },
      { name: 'rebalanceCooldown', internalType: 'uint32', type: 'uint32' },
    ],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [
      { name: 'sender', internalType: 'address', type: 'address' },
      {
        name: 'key',
        internalType: 'struct PoolKey',
        type: 'tuple',
        components: [
          { name: 'currency0', internalType: 'Currency', type: 'address' },
          { name: 'currency1', internalType: 'Currency', type: 'address' },
          { name: 'fee', internalType: 'uint24', type: 'uint24' },
          { name: 'tickSpacing', internalType: 'int24', type: 'int24' },
          { name: 'hooks', internalType: 'contract IHooks', type: 'address' },
        ],
      },
      {
        name: 'params',
        internalType: 'struct ModifyLiquidityParams',
        type: 'tuple',
        components: [
          { name: 'tickLower', internalType: 'int24', type: 'int24' },
          { name: 'tickUpper', internalType: 'int24', type: 'int24' },
          { name: 'liquidityDelta', internalType: 'int256', type: 'int256' },
          { name: 'salt', internalType: 'bytes32', type: 'bytes32' },
        ],
      },
      { name: 'delta0', internalType: 'BalanceDelta', type: 'int256' },
      { name: 'delta1', internalType: 'BalanceDelta', type: 'int256' },
      { name: 'hookData', internalType: 'bytes', type: 'bytes' },
    ],
    name: 'afterAddLiquidity',
    outputs: [
      { name: '', internalType: 'bytes4', type: 'bytes4' },
      { name: '', internalType: 'BalanceDelta', type: 'int256' },
    ],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [
      { name: 'sender', internalType: 'address', type: 'address' },
      {
        name: 'key',
        internalType: 'struct PoolKey',
        type: 'tuple',
        components: [
          { name: 'currency0', internalType: 'Currency', type: 'address' },
          { name: 'currency1', internalType: 'Currency', type: 'address' },
          { name: 'fee', internalType: 'uint24', type: 'uint24' },
          { name: 'tickSpacing', internalType: 'int24', type: 'int24' },
          { name: 'hooks', internalType: 'contract IHooks', type: 'address' },
        ],
      },
      { name: 'amount0', internalType: 'uint256', type: 'uint256' },
      { name: 'amount1', internalType: 'uint256', type: 'uint256' },
      { name: 'hookData', internalType: 'bytes', type: 'bytes' },
    ],
    name: 'afterDonate',
    outputs: [{ name: '', internalType: 'bytes4', type: 'bytes4' }],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [
      { name: 'sender', internalType: 'address', type: 'address' },
      {
        name: 'key',
        internalType: 'struct PoolKey',
        type: 'tuple',
        components: [
          { name: 'currency0', internalType: 'Currency', type: 'address' },
          { name: 'currency1', internalType: 'Currency', type: 'address' },
          { name: 'fee', internalType: 'uint24', type: 'uint24' },
          { name: 'tickSpacing', internalType: 'int24', type: 'int24' },
          { name: 'hooks', internalType: 'contract IHooks', type: 'address' },
        ],
      },
      { name: 'sqrtPriceX96', internalType: 'uint160', type: 'uint160' },
      { name: 'tick', internalType: 'int24', type: 'int24' },
    ],
    name: 'afterInitialize',
    outputs: [{ name: '', internalType: 'bytes4', type: 'bytes4' }],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [
      { name: 'sender', internalType: 'address', type: 'address' },
      {
        name: 'key',
        internalType: 'struct PoolKey',
        type: 'tuple',
        components: [
          { name: 'currency0', internalType: 'Currency', type: 'address' },
          { name: 'currency1', internalType: 'Currency', type: 'address' },
          { name: 'fee', internalType: 'uint24', type: 'uint24' },
          { name: 'tickSpacing', internalType: 'int24', type: 'int24' },
          { name: 'hooks', internalType: 'contract IHooks', type: 'address' },
        ],
      },
      {
        name: 'params',
        internalType: 'struct ModifyLiquidityParams',
        type: 'tuple',
        components: [
          { name: 'tickLower', internalType: 'int24', type: 'int24' },
          { name: 'tickUpper', internalType: 'int24', type: 'int24' },
          { name: 'liquidityDelta', internalType: 'int256', type: 'int256' },
          { name: 'salt', internalType: 'bytes32', type: 'bytes32' },
        ],
      },
      { name: 'delta0', internalType: 'BalanceDelta', type: 'int256' },
      { name: 'delta1', internalType: 'BalanceDelta', type: 'int256' },
      { name: 'hookData', internalType: 'bytes', type: 'bytes' },
    ],
    name: 'afterRemoveLiquidity',
    outputs: [
      { name: '', internalType: 'bytes4', type: 'bytes4' },
      { name: '', internalType: 'BalanceDelta', type: 'int256' },
    ],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [
      { name: 'sender', internalType: 'address', type: 'address' },
      {
        name: 'key',
        internalType: 'struct PoolKey',
        type: 'tuple',
        components: [
          { name: 'currency0', internalType: 'Currency', type: 'address' },
          { name: 'currency1', internalType: 'Currency', type: 'address' },
          { name: 'fee', internalType: 'uint24', type: 'uint24' },
          { name: 'tickSpacing', internalType: 'int24', type: 'int24' },
          { name: 'hooks', internalType: 'contract IHooks', type: 'address' },
        ],
      },
      {
        name: 'params',
        internalType: 'struct SwapParams',
        type: 'tuple',
        components: [
          { name: 'zeroForOne', internalType: 'bool', type: 'bool' },
          { name: 'amountSpecified', internalType: 'int256', type: 'int256' },
          {
            name: 'sqrtPriceLimitX96',
            internalType: 'uint160',
            type: 'uint160',
          },
        ],
      },
      { name: 'delta', internalType: 'BalanceDelta', type: 'int256' },
      { name: 'hookData', internalType: 'bytes', type: 'bytes' },
    ],
    name: 'afterSwap',
    outputs: [
      { name: '', internalType: 'bytes4', type: 'bytes4' },
      { name: '', internalType: 'int128', type: 'int128' },
    ],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [
      { name: 'sender', internalType: 'address', type: 'address' },
      {
        name: 'key',
        internalType: 'struct PoolKey',
        type: 'tuple',
        components: [
          { name: 'currency0', internalType: 'Currency', type: 'address' },
          { name: 'currency1', internalType: 'Currency', type: 'address' },
          { name: 'fee', internalType: 'uint24', type: 'uint24' },
          { name: 'tickSpacing', internalType: 'int24', type: 'int24' },
          { name: 'hooks', internalType: 'contract IHooks', type: 'address' },
        ],
      },
      {
        name: 'params',
        internalType: 'struct ModifyLiquidityParams',
        type: 'tuple',
        components: [
          { name: 'tickLower', internalType: 'int24', type: 'int24' },
          { name: 'tickUpper', internalType: 'int24', type: 'int24' },
          { name: 'liquidityDelta', internalType: 'int256', type: 'int256' },
          { name: 'salt', internalType: 'bytes32', type: 'bytes32' },
        ],
      },
      { name: 'hookData', internalType: 'bytes', type: 'bytes' },
    ],
    name: 'beforeAddLiquidity',
    outputs: [{ name: '', internalType: 'bytes4', type: 'bytes4' }],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [
      { name: 'sender', internalType: 'address', type: 'address' },
      {
        name: 'key',
        internalType: 'struct PoolKey',
        type: 'tuple',
        components: [
          { name: 'currency0', internalType: 'Currency', type: 'address' },
          { name: 'currency1', internalType: 'Currency', type: 'address' },
          { name: 'fee', internalType: 'uint24', type: 'uint24' },
          { name: 'tickSpacing', internalType: 'int24', type: 'int24' },
          { name: 'hooks', internalType: 'contract IHooks', type: 'address' },
        ],
      },
      { name: 'amount0', internalType: 'uint256', type: 'uint256' },
      { name: 'amount1', internalType: 'uint256', type: 'uint256' },
      { name: 'hookData', internalType: 'bytes', type: 'bytes' },
    ],
    name: 'beforeDonate',
    outputs: [{ name: '', internalType: 'bytes4', type: 'bytes4' }],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [
      { name: 'sender', internalType: 'address', type: 'address' },
      {
        name: 'key',
        internalType: 'struct PoolKey',
        type: 'tuple',
        components: [
          { name: 'currency0', internalType: 'Currency', type: 'address' },
          { name: 'currency1', internalType: 'Currency', type: 'address' },
          { name: 'fee', internalType: 'uint24', type: 'uint24' },
          { name: 'tickSpacing', internalType: 'int24', type: 'int24' },
          { name: 'hooks', internalType: 'contract IHooks', type: 'address' },
        ],
      },
      { name: 'sqrtPriceX96', internalType: 'uint160', type: 'uint160' },
    ],
    name: 'beforeInitialize',
    outputs: [{ name: '', internalType: 'bytes4', type: 'bytes4' }],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [
      { name: 'sender', internalType: 'address', type: 'address' },
      {
        name: 'key',
        internalType: 'struct PoolKey',
        type: 'tuple',
        components: [
          { name: 'currency0', internalType: 'Currency', type: 'address' },
          { name: 'currency1', internalType: 'Currency', type: 'address' },
          { name: 'fee', internalType: 'uint24', type: 'uint24' },
          { name: 'tickSpacing', internalType: 'int24', type: 'int24' },
          { name: 'hooks', internalType: 'contract IHooks', type: 'address' },
        ],
      },
      {
        name: 'params',
        internalType: 'struct ModifyLiquidityParams',
        type: 'tuple',
        components: [
          { name: 'tickLower', internalType: 'int24', type: 'int24' },
          { name: 'tickUpper', internalType: 'int24', type: 'int24' },
          { name: 'liquidityDelta', internalType: 'int256', type: 'int256' },
          { name: 'salt', internalType: 'bytes32', type: 'bytes32' },
        ],
      },
      { name: 'hookData', internalType: 'bytes', type: 'bytes' },
    ],
    name: 'beforeRemoveLiquidity',
    outputs: [{ name: '', internalType: 'bytes4', type: 'bytes4' }],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [
      { name: 'sender', internalType: 'address', type: 'address' },
      {
        name: 'key',
        internalType: 'struct PoolKey',
        type: 'tuple',
        components: [
          { name: 'currency0', internalType: 'Currency', type: 'address' },
          { name: 'currency1', internalType: 'Currency', type: 'address' },
          { name: 'fee', internalType: 'uint24', type: 'uint24' },
          { name: 'tickSpacing', internalType: 'int24', type: 'int24' },
          { name: 'hooks', internalType: 'contract IHooks', type: 'address' },
        ],
      },
      {
        name: 'params',
        internalType: 'struct SwapParams',
        type: 'tuple',
        components: [
          { name: 'zeroForOne', internalType: 'bool', type: 'bool' },
          { name: 'amountSpecified', internalType: 'int256', type: 'int256' },
          {
            name: 'sqrtPriceLimitX96',
            internalType: 'uint160',
            type: 'uint160',
          },
        ],
      },
      { name: 'hookData', internalType: 'bytes', type: 'bytes' },
    ],
    name: 'beforeSwap',
    outputs: [
      { name: '', internalType: 'bytes4', type: 'bytes4' },
      { name: '', internalType: 'BeforeSwapDelta', type: 'int256' },
      { name: '', internalType: 'uint24', type: 'uint24' },
    ],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [],
    name: 'getDeployer',
    outputs: [{ name: '', internalType: 'address', type: 'address' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    inputs: [],
    name: 'getHookPermissions',
    outputs: [
      {
        name: '',
        internalType: 'struct Hooks.Permissions',
        type: 'tuple',
        components: [
          { name: 'beforeInitialize', internalType: 'bool', type: 'bool' },
          { name: 'afterInitialize', internalType: 'bool', type: 'bool' },
          { name: 'beforeAddLiquidity', internalType: 'bool', type: 'bool' },
          { name: 'afterAddLiquidity', internalType: 'bool', type: 'bool' },
          { name: 'beforeRemoveLiquidity', internalType: 'bool', type: 'bool' },
          { name: 'afterRemoveLiquidity', internalType: 'bool', type: 'bool' },
          { name: 'beforeSwap', internalType: 'bool', type: 'bool' },
          { name: 'afterSwap', internalType: 'bool', type: 'bool' },
          { name: 'beforeDonate', internalType: 'bool', type: 'bool' },
          { name: 'afterDonate', internalType: 'bool', type: 'bool' },
          { name: 'beforeSwapReturnDelta', internalType: 'bool', type: 'bool' },
          { name: 'afterSwapReturnDelta', internalType: 'bool', type: 'bool' },
          {
            name: 'afterAddLiquidityReturnDelta',
            internalType: 'bool',
            type: 'bool',
          },
          {
            name: 'afterRemoveLiquidityReturnDelta',
            internalType: 'bool',
            type: 'bool',
          },
        ],
      },
    ],
    stateMutability: 'pure',
  },
  {
    type: 'function',
    inputs: [{ name: 'leader', internalType: 'address', type: 'address' }],
    name: 'getLeaderStats',
    outputs: [
      {
        name: '',
        internalType: 'struct SyndicateHook.LeaderStats',
        type: 'tuple',
        components: [
          { name: 'syndicatesOpened', internalType: 'uint32', type: 'uint32' },
          { name: 'syndicatesClosed', internalType: 'uint32', type: 'uint32' },
          { name: 'followerJoins', internalType: 'uint32', type: 'uint32' },
          { name: 'autoExits', internalType: 'uint32', type: 'uint32' },
          { name: 'sumNetVsHodl', internalType: 'int256', type: 'int256' },
        ],
      },
    ],
    stateMutability: 'view',
  },
  {
    type: 'function',
    inputs: [],
    name: 'getMaxSqrtPriceDeviationBps',
    outputs: [{ name: '', internalType: 'uint16', type: 'uint16' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    inputs: [],
    name: 'getRebalanceCooldown',
    outputs: [{ name: '', internalType: 'uint32', type: 'uint32' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    inputs: [],
    name: 'getRouter',
    outputs: [{ name: '', internalType: 'address', type: 'address' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    inputs: [{ name: 'syndicateId', internalType: 'uint256', type: 'uint256' }],
    name: 'getSyndicateRecord',
    outputs: [
      {
        name: '',
        internalType: 'struct SyndicateHook.SyndicateRecord',
        type: 'tuple',
        components: [
          { name: 'leader', internalType: 'address', type: 'address' },
          { name: 'openedAt', internalType: 'uint64', type: 'uint64' },
          { name: 'closedAt', internalType: 'uint64', type: 'uint64' },
          { name: 'rebalanceCount', internalType: 'uint32', type: 'uint32' },
          { name: 'followerJoins', internalType: 'uint32', type: 'uint32' },
          {
            name: 'exitReason',
            internalType: 'enum ExitReason',
            type: 'uint8',
          },
          { name: 'poolId', internalType: 'PoolId', type: 'bytes32' },
          { name: 'amount0In', internalType: 'uint128', type: 'uint128' },
          { name: 'amount1In', internalType: 'uint128', type: 'uint128' },
          { name: 'amount0Out', internalType: 'uint128', type: 'uint128' },
          { name: 'amount1Out', internalType: 'uint128', type: 'uint128' },
          { name: 'fees0', internalType: 'uint128', type: 'uint128' },
          { name: 'fees1', internalType: 'uint128', type: 'uint128' },
          { name: 'lastRebalanceAt', internalType: 'uint64', type: 'uint64' },
          { name: 'netVsHodl', internalType: 'int256', type: 'int256' },
        ],
      },
    ],
    stateMutability: 'view',
  },
  {
    type: 'function',
    inputs: [{ name: 'poolId', internalType: 'PoolId', type: 'bytes32' }],
    name: 'peekSnapshot',
    outputs: [
      {
        name: 'snap',
        internalType: 'struct SyndicateHook.Snapshot',
        type: 'tuple',
        components: [
          { name: 'blockNumber', internalType: 'uint64', type: 'uint64' },
          { name: 'sqrtPriceX96', internalType: 'uint160', type: 'uint160' },
          { name: 'tick', internalType: 'int24', type: 'int24' },
          { name: 'liquidity', internalType: 'uint128', type: 'uint128' },
        ],
      },
    ],
    stateMutability: 'view',
  },
  {
    type: 'function',
    inputs: [],
    name: 'poolManager',
    outputs: [
      { name: '', internalType: 'contract IPoolManager', type: 'address' },
    ],
    stateMutability: 'view',
  },
  {
    type: 'function',
    inputs: [{ name: 'router', internalType: 'address', type: 'address' }],
    name: 'setRouter',
    outputs: [],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [
      {
        name: 'key',
        internalType: 'struct PoolKey',
        type: 'tuple',
        components: [
          { name: 'currency0', internalType: 'Currency', type: 'address' },
          { name: 'currency1', internalType: 'Currency', type: 'address' },
          { name: 'fee', internalType: 'uint24', type: 'uint24' },
          { name: 'tickSpacing', internalType: 'int24', type: 'int24' },
          { name: 'hooks', internalType: 'contract IHooks', type: 'address' },
        ],
      },
    ],
    name: 'snapshot',
    outputs: [
      {
        name: '',
        internalType: 'struct SyndicateHook.Snapshot',
        type: 'tuple',
        components: [
          { name: 'blockNumber', internalType: 'uint64', type: 'uint64' },
          { name: 'sqrtPriceX96', internalType: 'uint160', type: 'uint160' },
          { name: 'tick', internalType: 'int24', type: 'int24' },
          { name: 'liquidity', internalType: 'uint128', type: 'uint128' },
        ],
      },
    ],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [
      {
        name: 'key',
        internalType: 'struct PoolKey',
        type: 'tuple',
        components: [
          { name: 'currency0', internalType: 'Currency', type: 'address' },
          { name: 'currency1', internalType: 'Currency', type: 'address' },
          { name: 'fee', internalType: 'uint24', type: 'uint24' },
          { name: 'tickSpacing', internalType: 'int24', type: 'int24' },
          { name: 'hooks', internalType: 'contract IHooks', type: 'address' },
        ],
      },
    ],
    name: 'snapshotPrice',
    outputs: [
      { name: 'sqrtPriceX96', internalType: 'uint160', type: 'uint160' },
      { name: 'liquidity', internalType: 'uint128', type: 'uint128' },
    ],
    stateMutability: 'nonpayable',
  },
  {
    type: 'event',
    anonymous: false,
    inputs: [
      {
        name: 'router',
        internalType: 'address',
        type: 'address',
        indexed: true,
      },
    ],
    name: 'RouterSet',
  },
  {
    type: 'event',
    anonymous: false,
    inputs: [
      {
        name: 'poolId',
        internalType: 'PoolId',
        type: 'bytes32',
        indexed: true,
      },
      {
        name: 'blockNumber',
        internalType: 'uint64',
        type: 'uint64',
        indexed: false,
      },
      {
        name: 'sqrtPriceX96',
        internalType: 'uint160',
        type: 'uint160',
        indexed: false,
      },
      { name: 'tick', internalType: 'int24', type: 'int24', indexed: false },
      {
        name: 'liquidity',
        internalType: 'uint128',
        type: 'uint128',
        indexed: false,
      },
    ],
    name: 'SnapshotTaken',
  },
  {
    type: 'event',
    anonymous: false,
    inputs: [
      {
        name: 'syndicateId',
        internalType: 'uint256',
        type: 'uint256',
        indexed: true,
      },
      {
        name: 'leader',
        internalType: 'address',
        type: 'address',
        indexed: true,
      },
      {
        name: 'reason',
        internalType: 'enum ExitReason',
        type: 'uint8',
        indexed: false,
      },
      {
        name: 'netVsHodl',
        internalType: 'int256',
        type: 'int256',
        indexed: false,
      },
    ],
    name: 'SyndicateClosed',
  },
  {
    type: 'event',
    anonymous: false,
    inputs: [
      {
        name: 'syndicateId',
        internalType: 'uint256',
        type: 'uint256',
        indexed: true,
      },
      {
        name: 'actor',
        internalType: 'address',
        type: 'address',
        indexed: true,
      },
      {
        name: 'amount0',
        internalType: 'uint128',
        type: 'uint128',
        indexed: false,
      },
      {
        name: 'amount1',
        internalType: 'uint128',
        type: 'uint128',
        indexed: false,
      },
    ],
    name: 'SyndicateJoined',
  },
  {
    type: 'event',
    anonymous: false,
    inputs: [
      {
        name: 'syndicateId',
        internalType: 'uint256',
        type: 'uint256',
        indexed: true,
      },
      {
        name: 'leader',
        internalType: 'address',
        type: 'address',
        indexed: true,
      },
      {
        name: 'poolId',
        internalType: 'PoolId',
        type: 'bytes32',
        indexed: true,
      },
      {
        name: 'amount0',
        internalType: 'uint128',
        type: 'uint128',
        indexed: false,
      },
      {
        name: 'amount1',
        internalType: 'uint128',
        type: 'uint128',
        indexed: false,
      },
    ],
    name: 'SyndicateOpened',
  },
  {
    type: 'event',
    anonymous: false,
    inputs: [
      {
        name: 'syndicateId',
        internalType: 'uint256',
        type: 'uint256',
        indexed: true,
      },
      {
        name: 'tickLower',
        internalType: 'int24',
        type: 'int24',
        indexed: false,
      },
      {
        name: 'tickUpper',
        internalType: 'int24',
        type: 'int24',
        indexed: false,
      },
    ],
    name: 'SyndicateRebalanced',
  },
  { type: 'error', inputs: [], name: 'HookNotImplemented' },
  { type: 'error', inputs: [], name: 'NotPoolManager' },
  {
    type: 'error',
    inputs: [{ name: 'action', internalType: 'enum Action', type: 'uint8' }],
    name: 'SyndicateHook__InvalidAction',
  },
  { type: 'error', inputs: [], name: 'SyndicateHook__MissingAction' },
  { type: 'error', inputs: [], name: 'SyndicateHook__OnlyDeployer' },
  {
    type: 'error',
    inputs: [
      { name: 'sqrtPriceX96', internalType: 'uint160', type: 'uint160' },
      {
        name: 'snapshotSqrtPriceX96',
        internalType: 'uint160',
        type: 'uint160',
      },
    ],
    name: 'SyndicateHook__PriceDeviation',
  },
  {
    type: 'error',
    inputs: [
      { name: 'tick', internalType: 'int24', type: 'int24' },
      { name: 'tickLower', internalType: 'int24', type: 'int24' },
      { name: 'tickUpper', internalType: 'int24', type: 'int24' },
    ],
    name: 'SyndicateHook__RangeExcludesPrice',
  },
  {
    type: 'error',
    inputs: [{ name: 'readyAt', internalType: 'uint256', type: 'uint256' }],
    name: 'SyndicateHook__RebalanceCooldown',
  },
  { type: 'error', inputs: [], name: 'SyndicateHook__RouterAlreadySet' },
  {
    type: 'error',
    inputs: [{ name: 'syndicateId', internalType: 'uint256', type: 'uint256' }],
    name: 'SyndicateHook__SyndicateAlreadyOpen',
  },
  {
    type: 'error',
    inputs: [{ name: 'syndicateId', internalType: 'uint256', type: 'uint256' }],
    name: 'SyndicateHook__SyndicateNotOpen',
  },
  { type: 'error', inputs: [], name: 'SyndicateHook__ZeroAddress' },
] as const

//////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// SyndicateOrderBook
//////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export const syndicateOrderBookAbi = [
  {
    type: 'constructor',
    inputs: [
      {
        name: 'router',
        internalType: 'contract SyndicateRouter',
        type: 'address',
      },
      { name: 'hook', internalType: 'contract SyndicateHook', type: 'address' },
    ],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [{ name: 'orderId', internalType: 'uint256', type: 'uint256' }],
    name: 'cancelOrder',
    outputs: [],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [
      {
        name: 'key',
        internalType: 'struct PoolKey',
        type: 'tuple',
        components: [
          { name: 'currency0', internalType: 'Currency', type: 'address' },
          { name: 'currency1', internalType: 'Currency', type: 'address' },
          { name: 'fee', internalType: 'uint24', type: 'uint24' },
          { name: 'tickSpacing', internalType: 'int24', type: 'int24' },
          { name: 'hooks', internalType: 'contract IHooks', type: 'address' },
        ],
      },
      { name: 'deposit0', internalType: 'bool', type: 'bool' },
      { name: 'amount', internalType: 'uint128', type: 'uint128' },
      {
        name: 'terms',
        internalType: 'struct SyndicateOrderBook.OrderTerms',
        type: 'tuple',
        components: [
          { name: 'cutBps', internalType: 'uint16', type: 'uint16' },
          { name: 'minSkinBps', internalType: 'uint16', type: 'uint16' },
          { name: 'minManagerValue', internalType: 'uint128', type: 'uint128' },
          {
            name: 'minPoolLiquidity',
            internalType: 'uint128',
            type: 'uint128',
          },
        ],
      },
    ],
    name: 'createOrder',
    outputs: [{ name: 'orderId', internalType: 'uint256', type: 'uint256' }],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [
      { name: 'orderId', internalType: 'uint256', type: 'uint256' },
      {
        name: 'terms',
        internalType: 'struct SyndicateOrderBook.OrderTerms',
        type: 'tuple',
        components: [
          { name: 'cutBps', internalType: 'uint16', type: 'uint16' },
          { name: 'minSkinBps', internalType: 'uint16', type: 'uint16' },
          { name: 'minManagerValue', internalType: 'uint128', type: 'uint128' },
          {
            name: 'minPoolLiquidity',
            internalType: 'uint128',
            type: 'uint128',
          },
        ],
      },
    ],
    name: 'editOrder',
    outputs: [],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [
      { name: 'orderId', internalType: 'uint256', type: 'uint256' },
      { name: 'expectedVersion', internalType: 'uint32', type: 'uint32' },
      {
        name: 'p',
        internalType: 'struct SyndicateRouter.OpenParams',
        type: 'tuple',
        components: [
          { name: 'amount0', internalType: 'uint128', type: 'uint128' },
          { name: 'amount1', internalType: 'uint128', type: 'uint128' },
          { name: 'tickLower', internalType: 'int24', type: 'int24' },
          { name: 'tickUpper', internalType: 'int24', type: 'int24' },
          { name: 'minSkinBps', internalType: 'uint16', type: 'uint16' },
          { name: 'minLiquidity', internalType: 'uint128', type: 'uint128' },
          {
            name: 'publicTerms',
            internalType: 'struct SyndicateRouter.PublicTerms',
            type: 'tuple',
            components: [
              { name: 'cutBps', internalType: 'uint16', type: 'uint16' },
              {
                name: 'minJoinValue',
                internalType: 'uint128',
                type: 'uint128',
              },
            ],
          },
        ],
      },
    ],
    name: 'fillOrder',
    outputs: [
      { name: 'syndicateId', internalType: 'uint256', type: 'uint256' },
    ],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [],
    name: 'getHook',
    outputs: [
      { name: '', internalType: 'contract SyndicateHook', type: 'address' },
    ],
    stateMutability: 'view',
  },
  {
    type: 'function',
    inputs: [],
    name: 'getNextOrderId',
    outputs: [{ name: '', internalType: 'uint256', type: 'uint256' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    inputs: [{ name: 'orderId', internalType: 'uint256', type: 'uint256' }],
    name: 'getOrder',
    outputs: [
      {
        name: '',
        internalType: 'struct SyndicateOrderBook.Order',
        type: 'tuple',
        components: [
          { name: 'owner', internalType: 'address', type: 'address' },
          {
            name: 'status',
            internalType: 'enum SyndicateOrderBook.OrderStatus',
            type: 'uint8',
          },
          { name: 'deposit0', internalType: 'bool', type: 'bool' },
          { name: 'version', internalType: 'uint32', type: 'uint32' },
          { name: 'amount', internalType: 'uint128', type: 'uint128' },
          { name: 'syndicateId', internalType: 'uint256', type: 'uint256' },
          {
            name: 'terms',
            internalType: 'struct SyndicateOrderBook.OrderTerms',
            type: 'tuple',
            components: [
              { name: 'cutBps', internalType: 'uint16', type: 'uint16' },
              { name: 'minSkinBps', internalType: 'uint16', type: 'uint16' },
              {
                name: 'minManagerValue',
                internalType: 'uint128',
                type: 'uint128',
              },
              {
                name: 'minPoolLiquidity',
                internalType: 'uint128',
                type: 'uint128',
              },
            ],
          },
          {
            name: 'key',
            internalType: 'struct PoolKey',
            type: 'tuple',
            components: [
              { name: 'currency0', internalType: 'Currency', type: 'address' },
              { name: 'currency1', internalType: 'Currency', type: 'address' },
              { name: 'fee', internalType: 'uint24', type: 'uint24' },
              { name: 'tickSpacing', internalType: 'int24', type: 'int24' },
              {
                name: 'hooks',
                internalType: 'contract IHooks',
                type: 'address',
              },
            ],
          },
        ],
      },
    ],
    stateMutability: 'view',
  },
  {
    type: 'function',
    inputs: [],
    name: 'getRouter',
    outputs: [
      { name: '', internalType: 'contract SyndicateRouter', type: 'address' },
    ],
    stateMutability: 'view',
  },
  {
    type: 'event',
    anonymous: false,
    inputs: [
      {
        name: 'orderId',
        internalType: 'uint256',
        type: 'uint256',
        indexed: true,
      },
    ],
    name: 'OrderCancelled',
  },
  {
    type: 'event',
    anonymous: false,
    inputs: [
      {
        name: 'orderId',
        internalType: 'uint256',
        type: 'uint256',
        indexed: true,
      },
      {
        name: 'owner',
        internalType: 'address',
        type: 'address',
        indexed: true,
      },
      {
        name: 'poolId',
        internalType: 'PoolId',
        type: 'bytes32',
        indexed: true,
      },
      { name: 'deposit0', internalType: 'bool', type: 'bool', indexed: false },
      {
        name: 'amount',
        internalType: 'uint128',
        type: 'uint128',
        indexed: false,
      },
    ],
    name: 'OrderCreated',
  },
  {
    type: 'event',
    anonymous: false,
    inputs: [
      {
        name: 'orderId',
        internalType: 'uint256',
        type: 'uint256',
        indexed: true,
      },
      {
        name: 'version',
        internalType: 'uint32',
        type: 'uint32',
        indexed: false,
      },
      {
        name: 'terms',
        internalType: 'struct SyndicateOrderBook.OrderTerms',
        type: 'tuple',
        components: [
          { name: 'cutBps', internalType: 'uint16', type: 'uint16' },
          { name: 'minSkinBps', internalType: 'uint16', type: 'uint16' },
          { name: 'minManagerValue', internalType: 'uint128', type: 'uint128' },
          {
            name: 'minPoolLiquidity',
            internalType: 'uint128',
            type: 'uint128',
          },
        ],
        indexed: false,
      },
    ],
    name: 'OrderEdited',
  },
  {
    type: 'event',
    anonymous: false,
    inputs: [
      {
        name: 'orderId',
        internalType: 'uint256',
        type: 'uint256',
        indexed: true,
      },
      {
        name: 'syndicateId',
        internalType: 'uint256',
        type: 'uint256',
        indexed: true,
      },
      {
        name: 'leader',
        internalType: 'address',
        type: 'address',
        indexed: true,
      },
      {
        name: 'shares',
        internalType: 'uint128',
        type: 'uint128',
        indexed: false,
      },
    ],
    name: 'OrderFilled',
  },
  { type: 'error', inputs: [], name: 'ReentrancyGuardReentrantCall' },
  {
    type: 'error',
    inputs: [{ name: 'token', internalType: 'address', type: 'address' }],
    name: 'SafeERC20FailedOperation',
  },
  { type: 'error', inputs: [], name: 'SyndicateOrderBook__InvalidParams' },
  {
    type: 'error',
    inputs: [
      { name: 'value', internalType: 'uint256', type: 'uint256' },
      { name: 'minManagerValue', internalType: 'uint256', type: 'uint256' },
    ],
    name: 'SyndicateOrderBook__ManagerAmountBelowOrder',
  },
  {
    type: 'error',
    inputs: [],
    name: 'SyndicateOrderBook__NativeCurrencyUnsupported',
  },
  { type: 'error', inputs: [], name: 'SyndicateOrderBook__NotOrderOwner' },
  {
    type: 'error',
    inputs: [{ name: 'orderId', internalType: 'uint256', type: 'uint256' }],
    name: 'SyndicateOrderBook__OrderNotOpen',
  },
  {
    type: 'error',
    inputs: [
      { name: 'expected', internalType: 'uint32', type: 'uint32' },
      { name: 'actual', internalType: 'uint32', type: 'uint32' },
    ],
    name: 'SyndicateOrderBook__OrderVersionChanged',
  },
  {
    type: 'error',
    inputs: [
      { name: 'liquidity', internalType: 'uint128', type: 'uint128' },
      { name: 'required', internalType: 'uint128', type: 'uint128' },
    ],
    name: 'SyndicateOrderBook__PoolLiquidityTooLow',
  },
  {
    type: 'error',
    inputs: [
      { name: 'minSkinBps', internalType: 'uint16', type: 'uint16' },
      { name: 'orderMinSkinBps', internalType: 'uint16', type: 'uint16' },
    ],
    name: 'SyndicateOrderBook__SkinBelowOrder',
  },
  { type: 'error', inputs: [], name: 'SyndicateOrderBook__WrongHook' },
] as const

//////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
// SyndicateRouter
//////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////

export const syndicateRouterAbi = [
  {
    type: 'constructor',
    inputs: [
      {
        name: 'poolManager',
        internalType: 'contract IPoolManager',
        type: 'address',
      },
      { name: 'hook', internalType: 'contract SyndicateHook', type: 'address' },
    ],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [
      {
        name: 'key',
        internalType: 'struct PoolKey',
        type: 'tuple',
        components: [
          { name: 'currency0', internalType: 'Currency', type: 'address' },
          { name: 'currency1', internalType: 'Currency', type: 'address' },
          { name: 'fee', internalType: 'uint24', type: 'uint24' },
          { name: 'tickSpacing', internalType: 'int24', type: 'int24' },
          { name: 'hooks', internalType: 'contract IHooks', type: 'address' },
        ],
      },
      { name: 'leaderLiquidity', internalType: 'uint128', type: 'uint128' },
    ],
    name: 'breakEvenCutBps',
    outputs: [{ name: '', internalType: 'uint256', type: 'uint256' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    inputs: [{ name: 'currency', internalType: 'Currency', type: 'address' }],
    name: 'claim',
    outputs: [{ name: 'amount', internalType: 'uint256', type: 'uint256' }],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [
      { name: 'currencies', internalType: 'Currency[]', type: 'address[]' },
    ],
    name: 'claimMany',
    outputs: [
      { name: 'amounts', internalType: 'uint256[]', type: 'uint256[]' },
    ],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [{ name: 'syndicateId', internalType: 'uint256', type: 'uint256' }],
    name: 'collectFees',
    outputs: [],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [{ name: 'syndicateId', internalType: 'uint256', type: 'uint256' }],
    name: 'getCapacityShares',
    outputs: [{ name: '', internalType: 'uint256', type: 'uint256' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    inputs: [
      { name: 'user', internalType: 'address', type: 'address' },
      { name: 'currency', internalType: 'Currency', type: 'address' },
    ],
    name: 'getClaimable',
    outputs: [{ name: '', internalType: 'uint256', type: 'uint256' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    inputs: [],
    name: 'getDeployer',
    outputs: [{ name: '', internalType: 'address', type: 'address' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    inputs: [
      { name: 'syndicateId', internalType: 'uint256', type: 'uint256' },
      { name: 'follower', internalType: 'address', type: 'address' },
    ],
    name: 'getFollower',
    outputs: [
      {
        name: '',
        internalType: 'struct SyndicateRouter.Follower',
        type: 'tuple',
        components: [
          { name: 'shares', internalType: 'uint128', type: 'uint128' },
          { name: 'cutBps', internalType: 'uint16', type: 'uint16' },
          { name: 'debt0', internalType: 'uint256', type: 'uint256' },
          { name: 'debt1', internalType: 'uint256', type: 'uint256' },
        ],
      },
    ],
    stateMutability: 'view',
  },
  {
    type: 'function',
    inputs: [
      { name: 'syndicateId', internalType: 'uint256', type: 'uint256' },
      { name: 'follower', internalType: 'address', type: 'address' },
    ],
    name: 'getFollowerOwed',
    outputs: [
      { name: 'owed0', internalType: 'uint256', type: 'uint256' },
      { name: 'owed1', internalType: 'uint256', type: 'uint256' },
    ],
    stateMutability: 'view',
  },
  {
    type: 'function',
    inputs: [],
    name: 'getHook',
    outputs: [
      { name: '', internalType: 'contract SyndicateHook', type: 'address' },
    ],
    stateMutability: 'view',
  },
  {
    type: 'function',
    inputs: [],
    name: 'getNextSyndicateId',
    outputs: [{ name: '', internalType: 'uint256', type: 'uint256' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    inputs: [],
    name: 'getOrderBook',
    outputs: [{ name: '', internalType: 'address', type: 'address' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    inputs: [
      { name: 'syndicateId', internalType: 'uint256', type: 'uint256' },
      { name: 'follower', internalType: 'address', type: 'address' },
    ],
    name: 'getPendingLeaderCut',
    outputs: [
      { name: 'cut0', internalType: 'uint256', type: 'uint256' },
      { name: 'cut1', internalType: 'uint256', type: 'uint256' },
    ],
    stateMutability: 'view',
  },
  {
    type: 'function',
    inputs: [],
    name: 'getPoolManager',
    outputs: [
      { name: '', internalType: 'contract IPoolManager', type: 'address' },
    ],
    stateMutability: 'view',
  },
  {
    type: 'function',
    inputs: [{ name: 'syndicateId', internalType: 'uint256', type: 'uint256' }],
    name: 'getSyndicate',
    outputs: [
      {
        name: '',
        internalType: 'struct SyndicateRouter.Syndicate',
        type: 'tuple',
        components: [
          { name: 'leader', internalType: 'address', type: 'address' },
          { name: 'open', internalType: 'bool', type: 'bool' },
          { name: 'minSkinBps', internalType: 'uint16', type: 'uint16' },
          { name: 'tickLower', internalType: 'int24', type: 'int24' },
          { name: 'tickUpper', internalType: 'int24', type: 'int24' },
          { name: 'liquidity', internalType: 'uint128', type: 'uint128' },
          { name: 'totalShares', internalType: 'uint128', type: 'uint128' },
          { name: 'leaderShares', internalType: 'uint128', type: 'uint128' },
          { name: 'idle0', internalType: 'uint128', type: 'uint128' },
          { name: 'idle1', internalType: 'uint128', type: 'uint128' },
          {
            name: 'publicTerms',
            internalType: 'struct SyndicateRouter.PublicTerms',
            type: 'tuple',
            components: [
              { name: 'cutBps', internalType: 'uint16', type: 'uint16' },
              {
                name: 'minJoinValue',
                internalType: 'uint128',
                type: 'uint128',
              },
            ],
          },
          { name: 'accGross0X128', internalType: 'uint256', type: 'uint256' },
          { name: 'accGross1X128', internalType: 'uint256', type: 'uint256' },
          {
            name: 'closePerShare0X128',
            internalType: 'uint256',
            type: 'uint256',
          },
          {
            name: 'closePerShare1X128',
            internalType: 'uint256',
            type: 'uint256',
          },
          {
            name: 'key',
            internalType: 'struct PoolKey',
            type: 'tuple',
            components: [
              { name: 'currency0', internalType: 'Currency', type: 'address' },
              { name: 'currency1', internalType: 'Currency', type: 'address' },
              { name: 'fee', internalType: 'uint24', type: 'uint24' },
              { name: 'tickSpacing', internalType: 'int24', type: 'int24' },
              {
                name: 'hooks',
                internalType: 'contract IHooks',
                type: 'address',
              },
            ],
          },
        ],
      },
    ],
    stateMutability: 'view',
  },
  {
    type: 'function',
    inputs: [
      { name: 'syndicateId', internalType: 'uint256', type: 'uint256' },
      {
        name: 'p',
        internalType: 'struct SyndicateRouter.JoinParams',
        type: 'tuple',
        components: [
          { name: 'amount0', internalType: 'uint128', type: 'uint128' },
          { name: 'amount1', internalType: 'uint128', type: 'uint128' },
          { name: 'minShares', internalType: 'uint128', type: 'uint128' },
          { name: 'maxCutBps', internalType: 'uint16', type: 'uint16' },
        ],
      },
    ],
    name: 'join',
    outputs: [{ name: 'shares', internalType: 'uint128', type: 'uint128' }],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [
      { name: 'syndicateId', internalType: 'uint256', type: 'uint256' },
      { name: 'follower', internalType: 'address', type: 'address' },
      { name: 'amount0', internalType: 'uint128', type: 'uint128' },
      { name: 'amount1', internalType: 'uint128', type: 'uint128' },
      { name: 'cutBps', internalType: 'uint16', type: 'uint16' },
    ],
    name: 'joinFor',
    outputs: [{ name: 'shares', internalType: 'uint128', type: 'uint128' }],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [{ name: 'syndicateId', internalType: 'uint256', type: 'uint256' }],
    name: 'leaderClose',
    outputs: [],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [
      { name: 'syndicateId', internalType: 'uint256', type: 'uint256' },
      { name: 'shares', internalType: 'uint128', type: 'uint128' },
    ],
    name: 'leaderWithdraw',
    outputs: [],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [
      { name: 'syndicateId', internalType: 'uint256', type: 'uint256' },
      { name: 'shares', internalType: 'uint128', type: 'uint128' },
    ],
    name: 'leave',
    outputs: [],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [
      { name: 'leader', internalType: 'address', type: 'address' },
      {
        name: 'key',
        internalType: 'struct PoolKey',
        type: 'tuple',
        components: [
          { name: 'currency0', internalType: 'Currency', type: 'address' },
          { name: 'currency1', internalType: 'Currency', type: 'address' },
          { name: 'fee', internalType: 'uint24', type: 'uint24' },
          { name: 'tickSpacing', internalType: 'int24', type: 'int24' },
          { name: 'hooks', internalType: 'contract IHooks', type: 'address' },
        ],
      },
      {
        name: 'p',
        internalType: 'struct SyndicateRouter.OpenParams',
        type: 'tuple',
        components: [
          { name: 'amount0', internalType: 'uint128', type: 'uint128' },
          { name: 'amount1', internalType: 'uint128', type: 'uint128' },
          { name: 'tickLower', internalType: 'int24', type: 'int24' },
          { name: 'tickUpper', internalType: 'int24', type: 'int24' },
          { name: 'minSkinBps', internalType: 'uint16', type: 'uint16' },
          { name: 'minLiquidity', internalType: 'uint128', type: 'uint128' },
          {
            name: 'publicTerms',
            internalType: 'struct SyndicateRouter.PublicTerms',
            type: 'tuple',
            components: [
              { name: 'cutBps', internalType: 'uint16', type: 'uint16' },
              {
                name: 'minJoinValue',
                internalType: 'uint128',
                type: 'uint128',
              },
            ],
          },
        ],
      },
      { name: 'amount0', internalType: 'uint128', type: 'uint128' },
      { name: 'amount1', internalType: 'uint128', type: 'uint128' },
    ],
    name: 'openFor',
    outputs: [
      { name: 'syndicateId', internalType: 'uint256', type: 'uint256' },
    ],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [
      {
        name: 'key',
        internalType: 'struct PoolKey',
        type: 'tuple',
        components: [
          { name: 'currency0', internalType: 'Currency', type: 'address' },
          { name: 'currency1', internalType: 'Currency', type: 'address' },
          { name: 'fee', internalType: 'uint24', type: 'uint24' },
          { name: 'tickSpacing', internalType: 'int24', type: 'int24' },
          { name: 'hooks', internalType: 'contract IHooks', type: 'address' },
        ],
      },
      {
        name: 'p',
        internalType: 'struct SyndicateRouter.OpenParams',
        type: 'tuple',
        components: [
          { name: 'amount0', internalType: 'uint128', type: 'uint128' },
          { name: 'amount1', internalType: 'uint128', type: 'uint128' },
          { name: 'tickLower', internalType: 'int24', type: 'int24' },
          { name: 'tickUpper', internalType: 'int24', type: 'int24' },
          { name: 'minSkinBps', internalType: 'uint16', type: 'uint16' },
          { name: 'minLiquidity', internalType: 'uint128', type: 'uint128' },
          {
            name: 'publicTerms',
            internalType: 'struct SyndicateRouter.PublicTerms',
            type: 'tuple',
            components: [
              { name: 'cutBps', internalType: 'uint16', type: 'uint16' },
              {
                name: 'minJoinValue',
                internalType: 'uint128',
                type: 'uint128',
              },
            ],
          },
        ],
      },
    ],
    name: 'openSyndicate',
    outputs: [
      { name: 'syndicateId', internalType: 'uint256', type: 'uint256' },
    ],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [
      { name: 'syndicateId', internalType: 'uint256', type: 'uint256' },
      { name: 'tickLower', internalType: 'int24', type: 'int24' },
      { name: 'tickUpper', internalType: 'int24', type: 'int24' },
      { name: 'minLiquidity', internalType: 'uint128', type: 'uint128' },
    ],
    name: 'rebalance',
    outputs: [],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [{ name: 'orderBook', internalType: 'address', type: 'address' }],
    name: 'setOrderBook',
    outputs: [],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [
      { name: 'syndicateId', internalType: 'uint256', type: 'uint256' },
      {
        name: 'publicTerms',
        internalType: 'struct SyndicateRouter.PublicTerms',
        type: 'tuple',
        components: [
          { name: 'cutBps', internalType: 'uint16', type: 'uint16' },
          { name: 'minJoinValue', internalType: 'uint128', type: 'uint128' },
        ],
      },
    ],
    name: 'setPublicTerms',
    outputs: [],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [
      { name: 'syndicateId', internalType: 'uint256', type: 'uint256' },
      { name: 'follower', internalType: 'address', type: 'address' },
    ],
    name: 'settleFor',
    outputs: [],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [
      { name: 'syndicateId', internalType: 'uint256', type: 'uint256' },
      { name: 'followers', internalType: 'address[]', type: 'address[]' },
    ],
    name: 'settleMany',
    outputs: [],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    inputs: [{ name: 'data', internalType: 'bytes', type: 'bytes' }],
    name: 'unlockCallback',
    outputs: [{ name: 'result', internalType: 'bytes', type: 'bytes' }],
    stateMutability: 'nonpayable',
  },
  {
    type: 'event',
    anonymous: false,
    inputs: [
      { name: 'user', internalType: 'address', type: 'address', indexed: true },
      {
        name: 'currency',
        internalType: 'Currency',
        type: 'address',
        indexed: true,
      },
      {
        name: 'amount',
        internalType: 'uint256',
        type: 'uint256',
        indexed: false,
      },
    ],
    name: 'Claimed',
  },
  {
    type: 'event',
    anonymous: false,
    inputs: [
      {
        name: 'syndicateId',
        internalType: 'uint256',
        type: 'uint256',
        indexed: true,
      },
      {
        name: 'fees0',
        internalType: 'uint256',
        type: 'uint256',
        indexed: false,
      },
      {
        name: 'fees1',
        internalType: 'uint256',
        type: 'uint256',
        indexed: false,
      },
    ],
    name: 'FeesDistributed',
  },
  {
    type: 'event',
    anonymous: false,
    inputs: [
      {
        name: 'syndicateId',
        internalType: 'uint256',
        type: 'uint256',
        indexed: true,
      },
      {
        name: 'follower',
        internalType: 'address',
        type: 'address',
        indexed: true,
      },
      {
        name: 'net0',
        internalType: 'uint256',
        type: 'uint256',
        indexed: false,
      },
      {
        name: 'net1',
        internalType: 'uint256',
        type: 'uint256',
        indexed: false,
      },
    ],
    name: 'FollowerSettled',
  },
  {
    type: 'event',
    anonymous: false,
    inputs: [
      {
        name: 'syndicateId',
        internalType: 'uint256',
        type: 'uint256',
        indexed: true,
      },
      { name: 'user', internalType: 'address', type: 'address', indexed: true },
      {
        name: 'shares',
        internalType: 'uint128',
        type: 'uint128',
        indexed: false,
      },
      {
        name: 'cutBps',
        internalType: 'uint16',
        type: 'uint16',
        indexed: false,
      },
    ],
    name: 'Joined',
  },
  {
    type: 'event',
    anonymous: false,
    inputs: [
      {
        name: 'syndicateId',
        internalType: 'uint256',
        type: 'uint256',
        indexed: true,
      },
      { name: 'user', internalType: 'address', type: 'address', indexed: true },
      {
        name: 'shares',
        internalType: 'uint128',
        type: 'uint128',
        indexed: false,
      },
    ],
    name: 'Left',
  },
  {
    type: 'event',
    anonymous: false,
    inputs: [
      {
        name: 'orderBook',
        internalType: 'address',
        type: 'address',
        indexed: true,
      },
    ],
    name: 'OrderBookSet',
  },
  {
    type: 'event',
    anonymous: false,
    inputs: [
      {
        name: 'syndicateId',
        internalType: 'uint256',
        type: 'uint256',
        indexed: true,
      },
      {
        name: 'cutBps',
        internalType: 'uint16',
        type: 'uint16',
        indexed: false,
      },
      {
        name: 'minJoinValue',
        internalType: 'uint128',
        type: 'uint128',
        indexed: false,
      },
    ],
    name: 'PublicTermsUpdated',
  },
  {
    type: 'event',
    anonymous: false,
    inputs: [
      {
        name: 'syndicateId',
        internalType: 'uint256',
        type: 'uint256',
        indexed: true,
      },
      {
        name: 'tickLower',
        internalType: 'int24',
        type: 'int24',
        indexed: false,
      },
      {
        name: 'tickUpper',
        internalType: 'int24',
        type: 'int24',
        indexed: false,
      },
      {
        name: 'liquidity',
        internalType: 'uint128',
        type: 'uint128',
        indexed: false,
      },
    ],
    name: 'Rebalanced',
  },
  {
    type: 'event',
    anonymous: false,
    inputs: [
      {
        name: 'syndicateId',
        internalType: 'uint256',
        type: 'uint256',
        indexed: true,
      },
      {
        name: 'reason',
        internalType: 'enum Action',
        type: 'uint8',
        indexed: false,
      },
    ],
    name: 'SyndicateClosed',
  },
  {
    type: 'event',
    anonymous: false,
    inputs: [
      {
        name: 'syndicateId',
        internalType: 'uint256',
        type: 'uint256',
        indexed: true,
      },
      {
        name: 'leader',
        internalType: 'address',
        type: 'address',
        indexed: true,
      },
      {
        name: 'poolId',
        internalType: 'PoolId',
        type: 'bytes32',
        indexed: true,
      },
      {
        name: 'minSkinBps',
        internalType: 'uint16',
        type: 'uint16',
        indexed: false,
      },
      {
        name: 'liquidity',
        internalType: 'uint128',
        type: 'uint128',
        indexed: false,
      },
    ],
    name: 'SyndicateOpened',
  },
  { type: 'error', inputs: [], name: 'ReentrancyGuardReentrantCall' },
  {
    type: 'error',
    inputs: [{ name: 'token', internalType: 'address', type: 'address' }],
    name: 'SafeERC20FailedOperation',
  },
  {
    type: 'error',
    inputs: [
      { name: 'value', internalType: 'uint256', type: 'uint256' },
      { name: 'minJoinValue', internalType: 'uint256', type: 'uint256' },
    ],
    name: 'SyndicateRouter__BelowMinimumJoin',
  },
  {
    type: 'error',
    inputs: [
      { name: 'leaderShares', internalType: 'uint256', type: 'uint256' },
      { name: 'totalSharesAfter', internalType: 'uint256', type: 'uint256' },
      { name: 'minSkinBps', internalType: 'uint16', type: 'uint16' },
    ],
    name: 'SyndicateRouter__CapacityReached',
  },
  {
    type: 'error',
    inputs: [
      { name: 'cutBps', internalType: 'uint16', type: 'uint16' },
      { name: 'maxCutBps', internalType: 'uint16', type: 'uint16' },
    ],
    name: 'SyndicateRouter__FeeAboveLimit',
  },
  {
    type: 'error',
    inputs: [
      { name: 'liquidity', internalType: 'uint128', type: 'uint128' },
      { name: 'minLiquidity', internalType: 'uint128', type: 'uint128' },
    ],
    name: 'SyndicateRouter__InsufficientLiquidity',
  },
  {
    type: 'error',
    inputs: [
      { name: 'requested', internalType: 'uint256', type: 'uint256' },
      { name: 'available', internalType: 'uint256', type: 'uint256' },
    ],
    name: 'SyndicateRouter__InsufficientShares',
  },
  { type: 'error', inputs: [], name: 'SyndicateRouter__InvalidParams' },
  {
    type: 'error',
    inputs: [],
    name: 'SyndicateRouter__NativeCurrencyUnsupported',
  },
  { type: 'error', inputs: [], name: 'SyndicateRouter__NotDeployer' },
  { type: 'error', inputs: [], name: 'SyndicateRouter__NotLeader' },
  { type: 'error', inputs: [], name: 'SyndicateRouter__NotOrderBook' },
  { type: 'error', inputs: [], name: 'SyndicateRouter__NotPoolManager' },
  { type: 'error', inputs: [], name: 'SyndicateRouter__OrderBookAlreadySet' },
  {
    type: 'error',
    inputs: [
      { name: 'shares', internalType: 'uint256', type: 'uint256' },
      { name: 'minShares', internalType: 'uint256', type: 'uint256' },
    ],
    name: 'SyndicateRouter__SharesBelowMinimum',
  },
  {
    type: 'error',
    inputs: [{ name: 'syndicateId', internalType: 'uint256', type: 'uint256' }],
    name: 'SyndicateRouter__SyndicateNotOpen',
  },
  { type: 'error', inputs: [], name: 'SyndicateRouter__WrongHook' },
  { type: 'error', inputs: [], name: 'SyndicateRouter__ZeroAddress' },
] as const
