using { fssync.catalog as db } from '../db/schema';

@impl: 'srv/impl/reviews-impl.ts'
service ReviewService {
  entity Reviews as projection on db.Reviews;
  action flag(review : Integer);
}
