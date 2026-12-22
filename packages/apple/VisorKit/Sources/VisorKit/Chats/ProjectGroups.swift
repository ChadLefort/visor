import Foundation

public enum ProjectGroups {
  public static func repositoryName(_ path: String) -> String {
    path.split(separator: "/").last.map(String.init) ?? path
  }

  public static func tone(_ color: String?) -> String {
    guard let color, color != "default" else { return "muted" }

    return color
  }
}
