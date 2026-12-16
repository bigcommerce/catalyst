import { type TadaDocumentNode } from 'gql.tada';
import {
  type DocumentNode,
  type FieldNode,
  Kind,
  OperationTypeNode,
  parse,
  type SelectionNode,
  type SelectionSetNode,
} from 'graphql';

// What the PO agent widget (store-b2b-agent-widget) may do as the buyer, by root field, so a new widget
// operation needs no change here: read the catalog and the buyer's own account, fill a cart, and start a
// PO upload. The buyer's other mutations (their password, addresses or wishlists, say) stay out.
const ALLOWED_QUERY_ROOTS: ReadonlySet<string> = new Set(['site', 'customer']);
const ALLOWED_MUTATION_ROOTS: ReadonlySet<string> = new Set(['cart', 'customer']);
// Of the customer mutations, only the PO agent's own.
const PO_AGENT_CUSTOMER_MUTATION = 'PurchaseOrder';

const isField = (selection: SelectionNode): selection is FieldNode => selection.kind === Kind.FIELD;

// The fields of a selection, or `null` when it holds a fragment, which could select what the rules
// do not allow.
const fieldsOf = (selectionSet?: SelectionSetNode): FieldNode[] | null => {
  const selections = selectionSet?.selections ?? [];
  const fields = selections.filter(isField);

  return fields.length === selections.length ? fields : null;
};

function isAllowedMutationRoot(root: FieldNode) {
  if (!ALLOWED_MUTATION_ROOTS.has(root.name.value)) {
    return false;
  }

  if (root.name.value !== 'customer') {
    return true;
  }

  const fields = fieldsOf(root.selectionSet);

  return Boolean(
    fields?.length &&
      fields.every((field) => field.name.value.includes(PO_AGENT_CUSTOMER_MUTATION)),
  );
}

// Returns the parsed document if the PO agent widget may send it, otherwise `null`.
export function parseAllowedPoAgentOperation(
  query: string,
): TadaDocumentNode<unknown, Record<string, unknown>> | null {
  let document: DocumentNode;

  try {
    document = parse(query);
  } catch {
    return null;
  }

  const [operation, ...otherDefinitions] = document.definitions;

  if (operation?.kind !== Kind.OPERATION_DEFINITION || otherDefinitions.length > 0) {
    return null;
  }

  const roots = fieldsOf(operation.selectionSet);

  if (!roots?.length) {
    return null;
  }

  switch (operation.operation) {
    case OperationTypeNode.QUERY:
      return roots.every((root) => ALLOWED_QUERY_ROOTS.has(root.name.value)) ? document : null;

    case OperationTypeNode.MUTATION:
      return roots.every(isAllowedMutationRoot) ? document : null;

    default:
      return null;
  }
}
