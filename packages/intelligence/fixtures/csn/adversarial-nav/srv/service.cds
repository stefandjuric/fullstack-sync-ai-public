using { demo.adversarial.alpha as a } from '../db/dup-a';
using { demo.adversarial.beta as b } from '../db/dup-b';

service AdversarialService {
  entity AlphaBooks as projection on a.Books;
  entity BetaBooks as projection on b.Books;

  action collide(name : String) returns String;
}

service TwinService {
  action collide(name : String) returns String;
}
