extension Ticket {
  public static var reviewStage: String { Contract.shared.reviewStage }

  public var awaitsReview: Bool { stage == Self.reviewStage && (status == .approval || status == .blocked) }
}
