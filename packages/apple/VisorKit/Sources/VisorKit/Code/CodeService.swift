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

extension VisorClient {
  public func codeChanges(in directory: String) -> AsyncStream<Void> {
    LiveStream(client: self, path: Self.path("/api/code/changes", ["folder": directory])).fileChanges()
  }
}

extension LiveStream {
  func fileChanges() -> AsyncStream<Void> {
    AsyncStream(bufferingPolicy: .bufferingNewest(1)) { heard in
      let opened = Shared(false)

      start(
        onOpen: {
          if opened.value { heard.yield() }

          opened.value = true
        },
        handle: { if $0.kind == .change { heard.yield() } })
      heard.onTermination = { _ in self.stop() }
    }
  }
}
