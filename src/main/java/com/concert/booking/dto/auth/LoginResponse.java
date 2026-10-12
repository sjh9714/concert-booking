package com.concert.booking.dto.auth;

public record LoginResponse(
        String token,
        Long userId,
        String email,
        String nickname,
        com.concert.booking.domain.UserRole role
) {
    public LoginResponse(String token, Long userId, String email, String nickname) {
        this(token, userId, email, nickname, com.concert.booking.domain.UserRole.USER);
    }
}
