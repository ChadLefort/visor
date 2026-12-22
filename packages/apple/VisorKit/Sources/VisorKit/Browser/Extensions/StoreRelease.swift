import Foundation

// oxlint-disable-next-line visor/comments -- the update service every Chromium browser asks
/// The newest version the Chrome Web Store has of an extension, for the Chromium that asks.
public struct StoreRelease: Equatable, Sendable {
  public let id: String
  public let version: String
  public let address: URL

  public static func question(about ids: [String], chromium: String) -> URL? {
    let asked = ids.map { "&x=id%3D\($0)%26v%3D0.0.0.0%26uc" }.joined()

    return URL(
      string: "https://clients2.google.com/service/update2/crx?response=updatecheck&os=mac&arch=arm64&prod=chromecrx"
        + "&prodchannel=stable&prodversion=\(chromium)&acceptformat=crx3\(asked)")
  }

  public static func read(_ answer: Data) -> [StoreRelease] {
    let reader = Reader()
    let parser = XMLParser(data: answer)

    parser.delegate = reader
    parser.parse()

    return reader.releases
  }

  private final class Reader: NSObject, XMLParserDelegate {
    var releases: [StoreRelease] = []
    private var id: String?

    func parser(
      _ parser: XMLParser, didStartElement name: String, namespaceURI: String?, qualifiedName: String?,
      attributes: [String: String] = [:]
    ) {
      if name == "app" { id = attributes["appid"] }

      guard name == "updatecheck", attributes["status"] == "ok", let id, let version = attributes["version"],
        let address = attributes["codebase"].flatMap(URL.init(string:)), address.scheme == "https"
      else { return }

      releases.append(StoreRelease(id: id, version: version, address: address))
    }
  }
}
