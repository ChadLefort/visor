import Foundation

public enum CodeService {
  public static let root = QueryKey("code")

  public static let directories = Query<[CodeDirectory]>.get(
    root.appending("folders"), "/api/code/folders")

  public static func tree(_ directory: String) -> Query<CodeTree> {
    .get(
      root.appending("tree", directory), VisorClient.path("/api/code/tree", ["folder": directory]))
  }
}
