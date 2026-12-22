import Foundation

public enum StoreManifest {
  // oxlint-disable-next-line visor/comments -- Chromium names an unpacked extension after its folder unless its manifest has a key
  /// With the key the extension keeps its id. One that reads a page only when its button is clicked can read every page,
  /// as only Chrome's own buttons give that access. One that names who may message it also hears Visor. One that runs a
  /// second copy for private windows runs once for all, or its popup would miss the tabs in ticket chats.
  public static func ours(_ store: Data, key: Data) throws -> Data {
    let read = try ExtensionManifest(json: store)

    guard var manifest = try JSONSerialization.jsonObject(with: store, options: .json5Allowed) as? [String: Any] else {
      throw StorePackage.Damage.format
    }

    manifest["key"] = key.base64EncodedString()

    if manifest["incognito"] as? String == "split" { manifest["incognito"] = "spanning" }

    if read.readsOnClick {
      manifest["host_permissions"] = (manifest["host_permissions"] as? [String] ?? []) + ["<all_urls>"]
    }

    if var listeners = manifest["externally_connectable"] as? [String: Any] {
      let named = listeners["ids"] as? [String] ?? []

      if !named.contains("*") {
        listeners["ids"] = named + [ExtensionScript.helperID]
        manifest["externally_connectable"] = listeners
      }
    }

    return try JSONSerialization.data(withJSONObject: manifest, options: [.sortedKeys, .withoutEscapingSlashes])
  }
}
