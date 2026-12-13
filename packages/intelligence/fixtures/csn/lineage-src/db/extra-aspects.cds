namespace fssync.lineage;

aspect Tagged {
  tags : many String;
}

// Second aspect also exposing `shared` — adversarial ambiguity when both included.
aspect AlsoShared {
  shared : String;
  flag   : Boolean;
}
