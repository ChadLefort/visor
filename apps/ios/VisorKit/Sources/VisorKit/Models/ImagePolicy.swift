import Foundation

/// Which pictures a piece of Markdown may load, as the web's image policy decides: the owner's Mac's
/// own in what Visor says, a Jira issue's own attachments, a pull request's GitHub pictures through
/// Visor, and nothing from anywhere else, so no other site learns it was read.
public enum ImagePolicy: Hashable, Sendable {
  case none, local, jira
  case github(repository: String, number: Int)

  /// Where Visor serves the picture `src` names, or nil when it stays as its description.
  public func source(_ src: String) -> String? {
    switch self {
    case .none:
      nil
    case .local:
      LocalImage.source(src)
    case .jira:
      src.wholeMatch(of: /\/api\/jira\/attachments\/\d{1,20}/) == nil ? nil : src
    case .github(let repository, let number):
      Self.githubImage(src).map {
        VisorClient.path("/api/github/pulls/\(repository)/\(number)/image", ["source": $0])
      }
    }
  }

  // GitHub's attachment and image-proxy addresses only, never repository pages or other hosts, as
  // `githubImageUrl` in packages/shared/src/images/github-images.ts allows.
  static func githubImage(_ src: String) -> String? {
    guard src.count <= 8192, src.firstMatch(of: /[\s\\]/) == nil, var url = URLComponents(string: src),
      url.scheme == "https", url.user == nil, url.password == nil, url.port == nil, let host = url.host
    else { return nil }

    let path = url.path
    let allowed =
      switch host {
      case "github.com":
        path.wholeMatch(
          of:
            /(?i)\/(?:user-attachments\/assets|[\w.-]+\/[\w.-]+\/assets\/\d+)\/[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}/
        ) != nil
      case "user-images.githubusercontent.com", "private-user-images.githubusercontent.com":
        path.wholeMatch(of: /(?i)\/\d+\/[\w.-]+\.(?:png|jpe?g|gif|webp)/) != nil
      case "camo.githubusercontent.com":
        path.wholeMatch(of: /(?i)\/[\da-f]{40,64}\/[\da-f]+/) != nil
      default:
        false
      }

    guard allowed else { return nil }

    url.fragment = nil

    return url.string
  }
}
