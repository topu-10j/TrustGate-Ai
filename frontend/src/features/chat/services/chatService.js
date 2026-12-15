import { GENERAL_CHAT_MODE_ENABLED, resetChatContext, sendChat } from "../../../services/api";
import { createSecureChatSender } from "./chatMode";

export const sendSecureChatMessage = createSecureChatSender(sendChat, GENERAL_CHAT_MODE_ENABLED);

export function clearServerChatContext(signal) {
  return resetChatContext(signal);
}
