import AppKit

// oxlint-disable-next-line visor/comments -- the folded sidebar keeps its list built at its open width, where the panes now stand, so frames alone don't say which part a view belongs to
protocol WindowPart: NSView {}

extension NSView {
  var windowPart: NSView? { sequence(first: self, next: \.superview).first { $0 is any WindowPart } }
}
