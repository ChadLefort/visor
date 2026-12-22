import Foundation

public enum ExtensionQuestion {
  public static func adding(_ store: ExtensionManifest, as ours: ExtensionManifest) -> String {
    var parts = [can(ours.access, or: "It asks for no access to your pages or data.", lead: "It can:")]

    if store.readsOnClick {
      parts.append(
        "In Chrome this extension reads a page only when you click its button. Here it can read every page you open.")
    }

    if !store.missing.isEmpty {
      parts.append("Won't work in Visor: its \(store.missing.formatted(.list(type: .and))).")
    }

    return parts.joined(separator: "\n\n")
  }

  public static func updating(_ extra: ExtensionAccess) -> String {
    can(extra, or: "", lead: "The new version also wants to:")
  }

  private static func can(_ access: ExtensionAccess, or nothing: String, lead: String) -> String {
    access.list.isEmpty ? nothing : ([lead] + access.list.map { "\u{2022} \($0)" }).joined(separator: "\n")
  }
}
