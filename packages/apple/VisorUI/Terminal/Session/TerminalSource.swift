import VisorKit

enum TerminalSource: Hashable {
  case shell(String, on: LinkMember?)
  case rex(session: String, block: String, on: LinkMember?)
  #if DEBUG
    case sample
  #endif

  var member: LinkMember? {
    switch self {
    case .shell(_, let member), .rex(_, _, let member): return member
    #if DEBUG
      case .sample: return nil
    #endif
    }
  }

  var logLabel: String {
    switch self {
    case .shell(let id, _): "shell(\(id))"
    case .rex(let session, let block, _): "rex(\(session)/\(block))"
    #if DEBUG
      case .sample: "sample"
    #endif
    }
  }
}
