public enum PageProblem: Equatable, Sendable {
  case unopened(String)
  case ended(PageEnd)
  case hung

  public var title: String {
    switch self {
    case .unopened: "Can't open the page"
    case .ended: "This page stopped working"
    case .hung: "This page isn't responding"
    }
  }

  public var line: String {
    switch self {
    case .unopened(let reason): reason
    case .ended(let end): end.line
    case .hung: "Wait for it to finish, or reload it and lose what you entered."
    }
  }

  public var action: String {
    if case .unopened = self { "Try again" } else { "Reload" }
  }
}

// oxlint-disable-next-line visor/comments -- the numbers of Chromium's cef_termination_status_t; on the Mac a page that filled its memory is reported like any other crash
public enum PageEnd: Int32, Sendable {
  case quit
  case killed
  case crashed
  case outOfMemory
  case neverStarted

  public init(status: Int32) {
    self = PageEnd(rawValue: status) ?? .quit
  }

  var line: String {
    switch self {
    case .quit: "It quit unexpectedly."
    case .killed: "Something outside the page ended it. macOS does this when memory runs low."
    case .crashed: "It crashed or ran out of memory."
    case .outOfMemory: "It ran out of memory."
    case .neverStarted: "Chromium couldn't start it."
    }
  }
}
