import Foundation

// oxlint-disable-next-line visor/comments -- without Runtime.enable, V8 adds a binding only to the script contexts that exist when it is asked
/// What the DevTools session behind the Vim keys hears of the page. Turning the runtime on would bring the binding to
/// every document by itself, but also everything the page logs, so each new document is told of and prepared instead.
public enum PageMessage: Equatable, Sendable {
  case arrived(frame: String)
  case prepared(context: Int)
  case report(PageReport)

  public init?(_ message: String) {
    guard let wire = try? JSONDecoder().decode(Wire.self, from: Data(message.utf8)) else { return nil }

    if let context = wire.result?.executionContextId {
      self = .prepared(context: context)
    } else if let frame = wire.result?.frameTree?.frame {
      self = .arrived(frame: frame.id)
    } else if wire.method == "Page.frameNavigated", let frame = wire.params?.frame, frame.parentId == nil {
      self = .arrived(frame: frame.id)
    } else if wire.method == "Runtime.bindingCalled", wire.params?.name == PageScript.binding,
      let payload = wire.params?.payload,
      let report = try? JSONDecoder().decode(PageReport.self, from: Data(payload.utf8))
    {
      self = .report(report)
    } else {
      return nil
    }
  }

  private struct Wire: Decodable {
    struct Frame: Decodable {
      let id: String
      let parentId: String?
    }

    struct Tree: Decodable { let frame: Frame }

    struct Params: Decodable {
      let frame: Frame?
      let name: String?
      let payload: String?
    }

    struct Reply: Decodable {
      let frameTree: Tree?
      let executionContextId: Int?
    }

    let method: String?
    let params: Params?
    let result: Reply?
  }
}
