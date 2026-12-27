export function handleChatKeyDown(event) {
  if (event.key !== 'Enter' || event.shiftKey) return;
  event.preventDefault();
  event.currentTarget.form?.requestSubmit();
}

export const handleAskMatchKeyDown = handleChatKeyDown;
