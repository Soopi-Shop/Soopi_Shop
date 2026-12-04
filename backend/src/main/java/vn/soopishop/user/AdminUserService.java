package vn.soopishop.user;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.annotation.Isolation;
import vn.soopishop.common.BusinessException;
import vn.soopishop.common.ErrorCode;
import static vn.soopishop.user.AdminUserDtos.*;

@Service
public class AdminUserService {
    private final AdminUserRepository users;
    public AdminUserService(AdminUserRepository users) { this.users = users; }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public AccountPage list(String query, User.Role role, User.Status status, int page, int size) {
        if (page < 0 || size < 1 || size > 100 || query.length() > 150) {
            throw new BusinessException(ErrorCode.VALIDATION_ERROR);
        }
        return users.search(query.strip(), role, status, page, size);
    }

    @Transactional
    public Account changeRole(String actorId, long id, User.Role role) {
        return change(actorId, id, role, null);
    }

    @Transactional
    public Account changeStatus(String actorId, long id, User.Status status) {
        return change(actorId, id, null, status);
    }

    private Account change(String actorId, long id, User.Role requestedRole, User.Status requestedStatus) {
        users.lockAdministration();
        Account actor = users.findActor(actorId).orElseThrow(() -> new BusinessException(ErrorCode.AUTH_FORBIDDEN));
        if (actor.status() == User.Status.LOCKED || actor.clerkDeletedAt() != null) throw new BusinessException(ErrorCode.AUTH_ACCOUNT_LOCKED);
        if (actor.role() != User.Role.ADMIN) throw new BusinessException(ErrorCode.AUTH_FORBIDDEN);
        Account target = users.findById(id).orElseThrow(() -> new BusinessException(ErrorCode.USER_NOT_FOUND));
        if (target.clerkDeletedAt() != null) throw new BusinessException(ErrorCode.USER_DELETED_ON_CLERK);
        User.Role role = requestedRole == null ? target.role() : requestedRole;
        User.Status status = requestedStatus == null ? target.status() : requestedStatus;
        if (actor.id() == id && status == User.Status.LOCKED) {
            throw new BusinessException(ErrorCode.USER_SELF_LOCK_NOT_ALLOWED);
        }
        if (target.role() == User.Role.ADMIN && target.status() == User.Status.ACTIVE
                && (role != User.Role.ADMIN || status != User.Status.ACTIVE) && users.countActiveAdmins() <= 1) {
            throw new BusinessException(ErrorCode.USER_LAST_ADMIN_REQUIRED);
        }
        if (role == target.role() && status == target.status()) return target;
        return users.update(id, role, status);
    }
}
