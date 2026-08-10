export { BRIEF_VERSION, briefHash, productIdentityBlock } from "./product_brief.js";
export {
  seatSpec,
  contractSpec,
  seatAndContractForMode,
} from "./contracts.js";
export { buildAgentTurn, wrapProductPrompt } from "./compose.js";
export type {
  AgentSeat,
  OutputContractId,
  AgentTurnRequest,
  ComposedAgentTurn,
} from "./types.js";
