import Foundation

/// Which pictures a piece of Markdown may load, as the web's image policy decides: the owner's Mac's
/// own in what Visor says, a Jira issue's own attachments, a pull request's GitHub pictures through
/// Visor, and nothing from anywhere else, so no other site learns it was read.
public enum ImagePolicy: Hashable, Sendable {
  case none, local, jira
  case github(repository: String, number: Int)

  public func source(_ src: String) -> String? {
    switch self {
    case .none:
      nil
    case .local:
      LocalImage.source(src)
    case .jira:
      Contract.regex(Contract.shared.jiraAttachment).flatMap { src.wholeMatch(of: $0) } == nil ? nil : src
    case .github(let repository, let number):
      Self.githubImage(src).map {
        let path = Contract.shared.imagePaths.github.replacing(":repository", with: repository)
          .replacing(":number", with: String(number))

        return VisorClient.path(path, ["source": $0])
      }
    }
  }

  // GitHub's attachment and image-proxy addresses only, never repository pages or other hosts, as
  // `githubImageUrl` in packages/shared/src/images/github-images.ts allows. Its host and scheme come
  // back in lower case, as a browser's URL writes them.
  static func githubImage(_ src: String) -> String? {
    guard src.utf16.count <= Contract.shared.limits.githubImage, src.firstMatch(of: /[\s\\]/) == nil,
      var url = URLComponents(string: src),
      url.scheme?.lowercased() == "https", url.user == nil, url.password == nil, url.port == nil,
      let host = url.host?.lowercased(), let path = Contract.shared.githubImages[host].flatMap(Contract.regex),
      url.percentEncodedPath.wholeMatch(of: path) != nil
    else { return nil }

    url.scheme = "https"
    url.host = host
    url.fragment = nil

    return url.string
  }
}

struct ImagePaths: Decodable, Sendable {
  let local: String
  // oxlint-disable-next-line visor/comments -- server sends a route template
  /// With `:repository` and `:number` to fill in.
  let github: String
}
