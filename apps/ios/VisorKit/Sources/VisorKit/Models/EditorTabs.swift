import Foundation

/// The files open in the editor, as its page reports them (`code/phone-tabs.ts`), for the menu in the
/// app's title that stands in for the page's tab row.
public struct EditorTabsReport: Decodable, Sendable, Hashable {
  public struct Tab: Decodable, Sendable, Hashable, Identifiable {
    public let path: String
    public let name: String
    /// The folder it's in, when another open file has the same name.
    public let folder: String?

    public var id: String { path }
  }

  public let folder: String
  public let tabs: [Tab]
  /// The one showing, which may be a file without a tab, like the README shown by default.
  public let active: String?

  /// The file showing, if it's one of the tabs.
  public var activeTab: Tab? { tabs.first { $0.path == active } }
}
