// Which plugin a page's call is for: the plugin whose page view has the sender's web contents id, never anything the page says.
// A sender that is not a plugin page (the app window, a stray frame) is refused.
export function pluginIdOfSender(views, senderId) {
  const id = views.get(senderId);
  if (!id) throw new Error("not a plugin page");
  return id;
}
