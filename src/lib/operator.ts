/** Who runs this instance, as the setting `OPERATOR_CONTACT` names them. */
export interface Operator {
  name: string;
  /** What visitors read: an email address, or one that starts with https://. */
  address: string;
  /** Where the link leads. */
  href: string;
}
